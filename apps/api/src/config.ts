export const config = {
  port: Number(process.env.PORT ?? 4000),
  webUrl: process.env.WEB_URL ?? 'http://localhost:3000',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-jwt-secret-change-me',
  ticketSecret: process.env.TICKET_SECRET ?? 'dev-ticket-secret-change-me',
  webhookSecret: process.env.WEBHOOK_SECRET ?? 'dev-webhook-secret-change-me',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  tz: process.env.CINEMA_TZ ?? 'Asia/Almaty',
  currency: process.env.CURRENCY ?? '₸',
  paymentProvider: process.env.PAYMENT_PROVIDER ?? 'mock',
  smtpUrl: process.env.SMTP_URL ?? '',
  mailFrom: process.env.MAIL_FROM ?? 'Кинотеатр <tickets@cinema.local>',
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN ?? '',
  maxSeatsPerOrder: 8,
  isProd: process.env.NODE_ENV === 'production',
};

if (config.isProd) {
  for (const k of ['JWT_SECRET', 'TICKET_SECRET', 'WEBHOOK_SECRET']) {
    if (!process.env[k] || process.env[k]!.startsWith('dev-')) throw new Error(`${k} must be set in production`);
  }
  if (config.paymentProvider === 'mock' && process.env.ALLOW_MOCK_PAYMENTS !== '1') {
    throw new Error('PAYMENT_PROVIDER=mock is not allowed in production (set ALLOW_MOCK_PAYMENTS=1 to override)');
  }
}
