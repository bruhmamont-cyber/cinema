import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
export default { reactStrictMode: true, poweredByHeader: false, outputFileTracingRoot: fileURLToPath(new URL('.', import.meta.url)) };
