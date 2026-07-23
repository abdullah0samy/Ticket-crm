import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'An unexpected error occurred. Please contact IT support.';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exResponse = exception.getResponse();
      message = typeof exResponse === 'string' ? exResponse : (exResponse as any).message || message;
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = HttpStatus.BAD_REQUEST;
        const target = exception.meta?.target as string[] | string | undefined;
        const fieldName = Array.isArray(target) ? target.join(', ') : (target || 'field');
        message = `Unique constraint violation. The provided value for ${fieldName} already exists.`;
      } else if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        message = 'Record not found in the database.';
      } else {
        status = HttpStatus.BAD_REQUEST;
        message = 'Database query error.';
      }
    } else if (exception instanceof Prisma.PrismaClientValidationError) {
      status = HttpStatus.BAD_REQUEST;
      message = 'Invalid data provided for database operation.';
    }

    // SECURITY FIX: Never expose stack traces in production
    const isProd = process.env.NODE_ENV === 'production';
    if (!isProd) {
      this.logger.error(`Unhandled Error: ${exception instanceof Error ? exception.message : exception}`, 
        exception instanceof Error ? exception.stack : '');
    }

    response.status(status).json({
      message: isProd && status === HttpStatus.INTERNAL_SERVER_ERROR
        ? 'An unexpected error occurred. Please contact IT support.'
        : message,
      requestId: request.headers['x-request-id'] || undefined,
      ...(isProd ? {} : { stack: exception instanceof Error ? exception.stack : undefined }),
    });
  }
}
