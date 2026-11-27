importScripts('./vendor/read-excel-file.min.js');

self.onmessage = async event => {
  try {
    const sheets = await self.readXlsxFile(event.data);
    self.postMessage({sheets});
  } catch {
    self.postMessage({error:'No se pudo leer el archivo. Comprueba que sea un .xlsx válido y sin contraseña.'});
  }
};
