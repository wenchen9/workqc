const { app } = require('electron');

app.whenReady().then(() => {
  console.log('SMOKE_READY');
  app.exit(0);
}).catch(err => {
  console.error('SMOKE_ERR', err);
  app.exit(1);
});

app.on('window-all-closed', () => app.exit(0));
