import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import * as express from 'express';
import crypto from 'crypto';
import { doubleCsrf } from 'csrf-csrf';

async function bootstrap() {
  // CRITICAL: Fail fast if required environment variables are not configured.
  // This mirrors the same pattern used in auth.utils.ts for JWT secrets.
  // Add any new required env vars here — never use silent fallbacks for security config.
  const requiredEnvVars: Record<string, string | undefined> = {
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
    CSRF_SECRET: process.env.CSRF_SECRET,
    FRONTEND_URL: process.env.FRONTEND_URL,
  };
  const missingVars = Object.entries(requiredEnvVars)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missingVars.length > 0) {
    console.error(`🔴 CRITICAL: Missing required environment variables: ${missingVars.join(', ')}`);
    console.error('  Set these in your .env file or deployment environment and restart.');
    process.exit(1);
  }
  // Safe to assert non-null from this point forward — process.exit() above guarantees it.
  const CSRF_SECRET = process.env.CSRF_SECRET as string;
  const FRONTEND_URL = process.env.FRONTEND_URL as string;

  const app = await NestFactory.create(AppModule);

  // BigInt serialization fix — same as Express app
  (BigInt.prototype as any).toJSON = function () {
    return this.toString();
  };

  // Helmet security headers (matching Express app.ts config exactly)
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:", "https://*"],
        connectSrc: ["'self'", "ws:", "wss:", FRONTEND_URL],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: [],
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: process.env.NODE_ENV === 'production' ? {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true,
    } : false,
    noSniff: true,
    frameguard: { action: 'deny' },
    xssFilter: true,
    referrerPolicy: { policy: 'same-origin' },
  }));

  // CORS (matching Express app.ts config)
  const corsOrigins = process.env.NODE_ENV === 'production'
    ? [FRONTEND_URL]
    : ['http://localhost:3000', 'http://localhost:5173', 'http://127.0.0.1:3000', 'http://127.0.0.1:5173'];

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  // Body parser limit matching Express
  app.use(morgan('dev'));
  app.use(express.json({ limit: '10mb' }));
  app.use(cookieParser());

  const csrfProtection = doubleCsrf({
    getSecret: () => CSRF_SECRET,
    getSessionIdentifier: (req) => req.ip || 'unknown',
    cookieName: 'x-csrf-token',
    cookieOptions: {
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
    },
    size: 64,
    getTokenFromRequest: (req) => req.headers['x-csrf-token'] as string,
  });
  app.use(csrfProtection.doubleCsrfProtection);
  app.use((req, res, next) => {
    res.cookie('x-csrf-token', csrfProtection.generateToken(req, res), {
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
    });
    next();
  });

  // Swagger / OpenAPI docs (disabled in production)
  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('ABCH Ticketing CRM API')
      .setDescription('REST API for ABCH Ticketing CRM — Enterprise ITSM Platform')
      .setVersion('2.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  const PORT = Number(process.env.NEST_PORT) || 4000;
  await app.listen(PORT, '0.0.0.0');
  console.log(`🏥 NestJS backend running on http://localhost:${PORT}`);
}
bootstrap();
