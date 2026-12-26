module.exports = {
  forbidden: [
    {
      name: 'no-cross-module-private-imports',
      severity: 'error',
      from: { path: '^src/modules/([^/]+)/' },
      to: {
        path: '^src/modules/([^/]+)/',
        pathNot: [
          '^src/modules/$1/',
          '^src/modules/[^/]+/public\\.ts$',
          '^src/modules/[^/]+/events/[^/]+\\.ts$',
        ],
      },
    },
    {
      name: 'no-common-to-modules',
      severity: 'error',
      from: { path: '^src/common/' },
      to: { path: '^src/modules/' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
};
