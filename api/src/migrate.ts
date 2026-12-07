import { migrate, pool } from './db';
await migrate();
console.log('Схема БД применена');
await pool.end();
