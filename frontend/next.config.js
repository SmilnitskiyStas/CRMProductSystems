const { PHASE_PRODUCTION_BUILD } = require('next/constants');
const { validateBuildApiUrl } = require('./build/api-config.cjs');
const createNextIntlPlugin = require('next-intl/plugin');

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

/** @type {import('next').NextConfig} */
const config = {
  output: 'standalone',
  async redirects() {
    return [
      { source: '/production/analytics', destination: '/analytics/production', permanent: false },
      { source: '/consumer-app/analytics', destination: '/analytics/mobile-app', permanent: false },
      { source: '/marketing-analytics/:path*', destination: '/analytics/marketing/:path*', permanent: false },
    ];
  },
};

module.exports = (phase) => {
  if (phase === PHASE_PRODUCTION_BUILD) {
    validateBuildApiUrl(process.env.NEXT_PUBLIC_API_URL, process.env.ALLOW_LOCAL_API_BUILD === 'true');
  }
  return withNextIntl(config);
};
