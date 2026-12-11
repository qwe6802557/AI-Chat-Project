module.exports = {
  apps: [
    {
      name: 'aichat-backend',
      script: 'dist/main.js',
      cwd: '/opt/aichat/backend',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '900M',
      env: {
        NODE_ENV: 'production',
        APP_PROCESS_ROLE: 'api',
      },
    },
    {
      name: 'aichat-worker',
      script: 'dist/worker.js',
      cwd: '/opt/aichat/backend',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '900M',
      env: {
        NODE_ENV: 'production',
        APP_PROCESS_ROLE: 'worker',
      },
    },
  ],
};
