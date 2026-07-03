import { Injectable, Inject } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import fs from 'fs';
import path from 'path';
import { EXPORTS_DIR } from '../../core/paths';

@Injectable()
export class CronService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async cleanupExports() {
    const now = new Date();
    const expiredExports = await this.prisma.exportHistory.findMany({
      where: { expiresAt: { lte: now } }
    });

    if (expiredExports.length === 0) return;

    const exportDir = EXPORTS_DIR;
    for (const rec of expiredExports) {
      if (rec.fileName) {
        const filePath = path.join(exportDir, rec.fileName);
        try {
          if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        } catch (err) {
          console.error(`Failed to delete expired file ${rec.fileName}:`, err);
        }
      }
    }

    const { count } = await this.prisma.exportHistory.deleteMany({
      where: { expiresAt: { lte: now } }
    });
  }

  async slaCheck() {
    const now = new Date();

    const breachedTickets = await this.prisma.ticket.findMany({
      where: {
        status: { notIn: ['resolved', 'closed'] },
        slaDeadline: { lt: now },
        slaBreachSent: false
      }
    });

    const pendingTickets = await this.prisma.ticket.findMany({
      where: {
        status: { notIn: ['resolved', 'closed'] },
        slaDeadline: { gt: now },
        slaWarningSent: false
      }
    });

    const deptIds = new Set<number>();
    for (const t of [...breachedTickets, ...pendingTickets]) {
      if (t.departmentId) deptIds.add(t.departmentId);
    }

    const deptUsersMap = new Map<number, { id: number }[]>();
    if (deptIds.size > 0) {
      const users = await this.prisma.user.findMany({
        where: { departmentId: { in: [...deptIds] }, isActive: true },
        select: { id: true, departmentId: true }
      });
      for (const u of users) {
        const list = deptUsersMap.get(u.departmentId!) || [];
        list.push({ id: u.id });
        deptUsersMap.set(u.departmentId!, list);
      }
    }

    const CHUNK_SIZE = 1000;
    const chunkedCreate = async (data: { userId: number; ticketId: number; eventType: string; titleEn: string; titleAr: string; bodyEn: string; bodyAr: string }[]) => {
      for (let i = 0; i < data.length; i += CHUNK_SIZE) {
        await this.prisma.notification.createMany({ data: data.slice(i, i + CHUNK_SIZE) });
      }
    };

    for (const ticket of breachedTickets) {
      const deptUsers = deptUsersMap.get(ticket.departmentId!) || [];
      if (deptUsers.length > 0) {
        await chunkedCreate(deptUsers.map(u => ({
          userId: u.id,
          ticketId: ticket.id,
          eventType: 'SLA_BREACH',
          titleEn: 'SLA Breach Alert',
          titleAr: 'تنبيه تجاوز اتفاقية مستوى الخدمة',
          bodyEn: `Ticket ${ticket.ticketNumber} has breached its SLA deadline.`,
          bodyAr: `تجاوزت التذكرة رقم ${ticket.ticketNumber} الموعد النهائي المحدد.`
        })));
      }

      await this.prisma.ticket.update({
        where: { id: ticket.id },
        data: { slaBreachSent: true }
      });
    }

    for (const ticket of pendingTickets) {
      if (!ticket.slaDeadline) continue;
      const totalSlaTime = ticket.slaDeadline.getTime() - ticket.createdAt.getTime();
      if (totalSlaTime <= 0) continue;
      const timeElapsed = now.getTime() - ticket.createdAt.getTime();
      const percentage = (timeElapsed / totalSlaTime) * 100;

      if (percentage >= 80) {
        const deptUsers = deptUsersMap.get(ticket.departmentId!) || [];
        if (deptUsers.length > 0) {
          await chunkedCreate(deptUsers.map(u => ({
            userId: u.id,
            ticketId: ticket.id,
            eventType: 'SLA_WARNING',
            titleEn: 'SLA Warning',
            titleAr: 'تحذير اتفاقية مستوى الخدمة',
            bodyEn: `Ticket ${ticket.ticketNumber} has consumed ${Math.round(percentage)}% of its SLA time.`,
            bodyAr: `استهلكت التذكرة رقم ${ticket.ticketNumber} حوالي ${Math.round(percentage)}% من الوقت المحدد.`
          })));
        }

        await this.prisma.ticket.update({
          where: { id: ticket.id },
          data: { slaWarningSent: true }
        });
      }
    }
  }

  async autoArchive() {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const ticketsToArchive = await this.prisma.ticket.findMany({
      where: {
        status: { in: ['resolved', 'closed'] },
        completedAt: { lt: thirtyDaysAgo },
        isArchived: false
      }
    });

    const systemAdmin = await this.prisma.user.findFirst({
      where: { role: 'super_admin' }
    });

    for (const ticket of ticketsToArchive) {
      await this.prisma.ticket.update({
        where: { id: ticket.id },
        data: { isArchived: true, archivedAt: new Date() }
      });

      await this.prisma.auditLog.create({
        data: {
          ticketId: ticket.id,
          userId: systemAdmin?.id || 1,
          action: 'AUTO_ARCHIVED',
          departmentId: ticket.departmentId,
          newData: { reason: 'Auto-archived after 30 days of inactivity' }
        }
      });
    }
  }
}
