const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const documentRelationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships';

function xmlText(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function recordsWorkbook(Zip, records, {date, stageOf, productLabels, regimeLabel}) {
  const zip = new Zip();
  const columns = [
    ['Teléfono', record => record.phone],
    ['Nombre completo', record => record.full_name],
    ['Institución', record => record.institution],
    ['Condición laboral', record => record.employment_condition],
    ['Régimen IMSS', regimeLabel],
    ['Tipo de crédito', record => productLabels[record.credit_type] ?? record.credit_type],
    ['Estado de nacimiento', record => record.birth_state],
    ['Fecha de nacimiento', record => record.birth_date],
    ['NSS o matrícula', record => record.employee_number],
    ['Etiqueta', stageOf],
    ['Fecha de creación', record => {
      const created = new Date(record.opened_at ?? record.created_at ?? '');
      return Number.isNaN(created.getTime()) ? '' : date.format(created);
    }],
    ['Creada por', record => record.c8_created_by],
  ];
  // Inline strings preserve leading zeros and keep user input out of formulas.
  const row = values => '<row>' + values.map(value =>
    '<c t="inlineStr"><is><t xml:space="preserve">' + xmlText(value) + '</t></is></c>'
  ).join('') + '</row>';
  const rows = [row(columns.map(([label]) => label)),
    ...records.map(record => row(columns.map(([, value]) => value(record))))];

  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  zip.file('_rels/.rels', '<Relationships xmlns="' + packageRelationships + '">' +
    '<Relationship Id="rId1" Type="' + documentRelationships + '/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', '<workbook xmlns="' + spreadsheet + '" xmlns:r="' + documentRelationships + '">' +
    '<sheets><sheet name="Registros" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<Relationships xmlns="' + packageRelationships + '">' +
    '<Relationship Id="rId1" Type="' + documentRelationships + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/worksheets/sheet1.xml', '<worksheet xmlns="' + spreadsheet + '">' +
    '<sheetData>' + rows.join('') + '</sheetData><autoFilter ref="A1:L' + rows.length + '"/></worksheet>');
  return zip;
}

export async function downloadRecordsExcel(records, options) {
  if (records.length > 1048575) throw new Error('La cantidad de leads excede el límite de una hoja de Excel.');
  await import('./vendor/jszip.min.js');
  const zip = recordsWorkbook(window.JSZip, records, options);
  const file = await zip.generateAsync({
    type: 'blob', compression: 'DEFLATE',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Mexico_City'}).format(new Date());
  link.download = 'CRM-C8-registros-' + today + '.xlsx';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
