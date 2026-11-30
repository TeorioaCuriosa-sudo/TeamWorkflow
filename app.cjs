// Ponto de entrada para alojamentos cPanel ("Setup Node.js App", Passenger).
// O servidor é um módulo ES e o Passenger carrega o ficheiro de arranque como CommonJS,
// por isso este pequeno ficheiro limita-se a abri-lo. Em "Application startup file" escreve: app.cjs
'use strict';

import('./server.js')
  .then((m) => m.start())
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
