export const productLabels = {nomina:'Crédito de nómina',domiciliado:'Crédito domiciliado'};

export const employmentByInstitution = {
  IMSS:['Activo','Pensionado','Jubilado'],
  ISSSTE:['Pensionado','Jubilado'],
  PEMEX:['Pensionado','Jubilado'],
  CFE:['Activo'],
  SEP:['Activo'],
};

export const regimeLabels = {'73':'Ley 73','322':'Registro Ley 322'};
const imssRegimeByCondition = {Pensionado:'73',Jubilado:'322'};

export function imssRegimeFor(institution, condition) {
  return institution === 'IMSS' && Object.hasOwn(imssRegimeByCondition, condition)
    ? imssRegimeByCondition[condition] : null;
}

export const usesImssRegime = (institution,condition) => imssRegimeFor(institution,condition) !== null;

export function regimeLabel(record) {
  return regimeLabels[imssRegimeFor(record.institution,record.employment_condition)] ?? '';
}

const nextStep = {
  'Número equivocado':'Verifica el teléfono en la fuente autorizada antes de intentar un nuevo contacto.',
  'Buzón de voz':'Registra el intento y programa el siguiente contacto.',
  Seguimiento:'Confirma los datos que faltan y acuerda el próximo contacto.',
  'En proceso':'Revisa el expediente y remítelo al originador por el canal autorizado.',
  'En espera del cliente':'Indica qué documento falta o debe reenviarse y acuerda la próxima llamada.',
};

const bankPrefixes = {
  BBVA:'012', Banamex:'002', Banorte:'072', HSBC:'021', Santander:'014',
  Scotiabank:'044', Inbursa:'036', Banregio:'058', BanCoppel:'137',
  BanBajío:'030', 'Banco Azteca':'127',
};
const supportedPortability = ['BBVA','Banamex','Banorte','HSBC','Santander'];
const otherPortability = ['Inbursa','Scotiabank','BanCoppel','Banca Mifel','CIBanco',
  'Banco del Bienestar','Banjército','Multiva','Actinver','Invex','Banregio','Ixe','Banco Azteca','BanBajío'];

function portabilityNote(portability, destination) {
  if (portability!=='si') return '';
  if (!destination) return 'Identifica el banco al que se transfieren los depósitos.';
  if (supportedPortability.includes(destination)) {
    return 'Solicita los estados de cuenta legibles del banco de origen y del banco receptor por el canal autorizado. La guía de capacitación indica conservar la portabilidad.';
  }
  if (otherPortability.includes(destination)) {
    return 'Este destino aparece como no admitido en la capacitación. Confirma con la Mesa de Validación antes de enviar el caso o cambiar la etiqueta.';
  }
  return 'El destino no está confirmado en la capacitación. Consulta a la Mesa de Validación.';
}

function institutionDocuments(institution,condition,regime) {
  if (institution==='IMSS') {
    return condition==='Activo'
      ? ['Revisa en los talones periodo de pago, matrícula, tipo de contratación, banco e importe líquido.',
         'FUMP (Formato Único de Movimientos de Personal) únicamente si la Mesa de Validación pide confirmar el tipo de plaza.']
      : regime==='73'
        ? ['Ley 73: revisa el Informe de Pago o la resolución de pensión conforme al expediente.',
           ...(condition==='Pensionado' ? ['Si el pensionado no cuenta con ninguno de los dos, solicita a Exitus Credit un talón extraordinario. Envía nombre completo, NSS, CURP y RFC por el canal autorizado.'] : [])]
        : regime==='322'
          ? ['Registro Ley 322: revisa el recibo de nómina de jubilación del extrabajador IMSS y verifica el tipo de pensión que aparece en el recibo.']
          : ['Confirma el régimen con el Informe de Pago, la resolución de pensión o el recibo de jubilación. Selecciona el régimen en la guía para ver el paso correspondiente.'];
  }
  if (institution==='PEMEX') return ['Talón de pensión jubilatoria de PEMEX y credencial institucional para validar identidad.'];
  if (institution==='ISSSTE') return ['En el talón ISSSTE, revisa mes de pago, código de deudo y neto. En la capacitación: 000 cesantía/vejez, 100 viudez y 200 concubinario.'];
  return [];
}

function originator(institution, condition) {
  if (institution === 'IMSS') return 'CrediConfía';
  if (institution === 'SEP' && condition === 'Activo') return 'Exitus Force (Exitus Credit)';
  if (['ISSSTE','PEMEX'].includes(institution) && ['Pensionado','Jubilado'].includes(condition)) {
    return 'Exitus Force (Exitus Credit)';
  }
  return '';
}

const promoter = 'DAMARA JANET LEE MUÑOZ';

function platformSteps(product,institution,condition,regime) {
  const steps = [];
  if (institution==='IMSS') {
    if (condition!=='Activo' && regime==='73') {
      steps.push('Simulación en SIPRE · Confirma si el cliente cuenta con acceso. Si olvidó su usuario o contraseña, oriéntalo para recuperarlos en el portal oficial y que él mismo ingrese sus datos.');
    } else if (condition==='Activo' || regime==='322') {
      steps.push('Simulación en SUAP · Confirma si el cliente cuenta con acceso. Si no puede entrar, el titular debe acudir al soporte oficial de SUAP. El equipo no restablece usuarios ni contraseñas de SUAP.');
    } else {
      steps.push('Simulación pendiente · Confirma el régimen IMSS con el documento de pensión para dirigir al cliente a SIPRE o SUAP.');
    }
    steps.push('SIPRE y SUAP se usan para simular. El agente nunca debe pedir que le dicten o envíen la contraseña, ni guardarla en el CRM.');
  }
  steps.push(product==='domiciliado' && institution==='IMSS'
    ? 'Solicitud · Canaliza por la ruta de CrediConfía. Para IMSS Domiciliado, usa el canal autorizado de esa operación.'
    : 'Solicitud · Captura en FORCE. En Promotor asignado selecciona '+promoter+'.');
  return steps;
}

export function creditGuidance({credit_type, institution, employment_condition, workflow_status, portability, destination, regime}) {
  if (['Aprobado','Rechazado'].includes(workflow_status)) {
    return {title:'Seguimiento del cierre',next:'Si guardas esta etiqueta, el lead quedará cerrado. Usa el resultado confirmado por el originador.',questions:[],documents:[]};
  }

  const next = nextStep[workflow_status] ?? nextStep.Seguimiento;
  if (!credit_type || !institution || !employment_condition) {
    return {title:'Identificar la ruta',next:'Selecciona el tipo de crédito, la institución y la condición laboral.',questions:[],documents:[]};
  }

  const questions = [
    employment_condition==='Activo'
      ? '¿Qué nombramiento o tipo de plaza tiene?'
      : '¿Qué tipo de pensión o jubilación recibe?',
    '¿En qué banco recibe sus ingresos?',
    '¿Cuánto le depositan después de deducciones y con qué frecuencia?',
    'Confirma la edad con la fecha de nacimiento.',
  ];

  const platforms = platformSteps(credit_type,institution,employment_condition,regime);
  if (usesImssRegime(institution,employment_condition)) {
    questions.unshift('¿Era trabajador del IMSS o recibe una pensión como afiliado? Confirma el régimen con el documento de pensión si hay duda.');
  }

  if (credit_type==='nomina') {
    const imss = institution==='IMSS';
    return {
      title:imss ? 'Crédito de nómina IMSS · FORCE' : 'Crédito de nómina · FORCE',
      next:imss
        ? 'Revisa la documentación y confirma las condiciones vigentes en el simulador que corresponda antes de ingresar la solicitud.'
        : 'Confirma con tu supervisor la documentación específica del convenio antes de capturar en FORCE.',
      questions,
      platforms,
      documents:imss ? [
        employment_condition==='Activo' ? 'Último recibo de nómina.' : 'Último recibo de pensión.',
        'Estado de cuenta y carta libranza.',
        'Carta de simulación: revisa folio, datos del cliente, tipo de crédito, entidad financiera y condiciones.',
        'Si se requiere asignar el folio de la carta libranza, usa el canal interno autorizado e indica convenio, folio, nombre, NSS o matrícula, promotora '+promoter+' y sucursal asignada.',
      ] : [],
    };
  }

  const route = employmentByInstitution[institution]?.includes(employment_condition)
    ? originator(institution,employment_condition) : '';
  if (!route) {
    return {
      title:'Domiciliado · Convenio por confirmar',
      next:'Consulta a tu supervisor. La matriz recibida no muestra esta combinación de institución y condición.',
      questions,
      platforms,
      documents:[],
    };
  }

  const proofOfIncome = employment_condition==='Activo'
    ? ['Últimos tres comprobantes de pago de nómina, completos y legibles.', 'Si el talón está timbrado, incluye la sección de datos fiscales.']
    : ['Talón de pago de pensión o jubilación, completo y legible. Si está timbrado, incluye la sección de datos fiscales.'];

  return {
    title:'Domiciliado · '+route,
    next: workflow_status==='En proceso'
      ? 'Verifica el expediente y confirma el convenio, banco y condiciones vigentes con '+route+' antes de remitirlo.'
      : next,
    questions,
    platforms,
    documents:[
      'INE vigente y legible por ambos lados, con las cuatro esquinas visibles y sin reflejos ni enmendaduras.',
      ...proofOfIncome,
      ...institutionDocuments(institution,employment_condition,regime),
      'Estado de cuenta legible de la cuenta que recibe el depósito, con carátula y detalle de movimientos.',
      'Cuando se requiera corroborar el depósito, solicita movimientos legibles donde se vea el concepto de nómina, pensión o referencia. Contrasta la terminación visible con el estado de cuenta.',
      'Si se presentan capturas de la app y la Mesa de Validación pide la pantalla de bienvenida, solicita esa captura por el canal autorizado.',
    ],
    bankValidation:true,
    validation3ds:'Si el originador indica que aplica 3DS, remite al flujo oficial. La secuencia de tres pasos queda pendiente de confirmar con las láminas operativas.',
    portability:portabilityNote(portability,destination),
    handling:'Envía documentos bancarios por el canal autorizado. Evita registrar CLABE completa, número completo de tarjeta, fotos bancarias, NIP, CVV o códigos de seguridad en el CRM.',
  };
}

export function attachCreditGuidance(form) {
  const target = form.querySelector('#credit-guide');
  const names = ['credit_type','institution','employment_condition','workflow_status','pension_regime'];
  const {institution,employment_condition:condition,pension_regime:regime} = form.elements;
  const regimeGroup = regime.closest('label');
  const originalInstitution = institution.value;
  const originalCondition = condition.dataset.original;
  let previousInstitution = originalInstitution;
  function syncConditions() {
    const available = employmentByInstitution[institution.value] ?? [];
    const previous = condition.value;
    const keepHistorical = institution.value===originalInstitution && originalCondition
      && !available.includes(originalCondition);
    condition.replaceChildren(new Option(keepHistorical ? 'Conservar condición histórica' : 'Selecciona',''),
      ...available.map(item=>new Option(item,item)));
    condition.required = !keepHistorical;
    if (available.includes(previous)) {
      condition.value = previous;
    } else if (available.length===1 && institution.value!==previousInstitution && !keepHistorical) {
      condition.value = available[0];
    }
    condition.disabled = available.length===0;
    previousInstitution = institution.value;
  }
  syncConditions();
  const recap = document.createElement('div');
  target.append(recap);
  const banking = document.createElement('details');
  banking.innerHTML = `<summary>Consultar portabilidad y prefijos CLABE</summary>
    <label>¿El cliente tiene portabilidad?<select id="guide-portability">
      <option value="">Por confirmar</option><option value="si">Sí</option><option value="no">No</option>
    </select></label>
    <label id="guide-destination-group" hidden>Banco receptor<select id="guide-destination">
      <option value="">Selecciona el banco</option>
      ${[...supportedPortability,...otherPortability,'Otro'].map(bank=>`<option>${bank}</option>`).join('')}
    </select></label>
    <p id="guide-bank-note" role="status"></p>
    <p>Prefijos de referencia de la capacitación. Sirven para identificar el banco y no determinan si el convenio acepta portabilidad.</p>
    <dl class="record-details">${Object.entries(bankPrefixes).map(([bank,prefix])=>`<dt>${bank}</dt><dd>${prefix}</dd>`).join('')}</dl>`;
  target.append(banking);
  const portability = banking.querySelector('#guide-portability');
  const destination = banking.querySelector('#guide-destination');
  const note = banking.querySelector('#guide-bank-note');
  function render() {
    const values = Object.fromEntries(names.map(name=>[name,form.elements[name].value]));
    const assignedRegime = imssRegimeFor(values.institution,values.employment_condition);
    regimeGroup.hidden = assignedRegime === null;
    regime.value = assignedRegime ?? '';
    const guide = creditGuidance({...values,portability:portability.value,destination:destination.value,regime:regime.value});
    const list = (label,items) => items.length
      ? `<h4>${label}</h4><ul>${items.map(item=>`<li>${item}</li>`).join('')}</ul>`
      : '';
    recap.innerHTML = `<h3>${guide.title}</h3><p><strong>Siguiente paso.</strong> ${guide.next}</p>
      ${list('Simulación y solicitud',guide.platforms ?? [])}
      ${list('Preguntas para la llamada',guide.questions)}
      ${list('Documentación para pedir',guide.documents)}
      ${guide.handling?`<p>${guide.handling}</p>`:''}
      ${guide.validation3ds?`<p><strong>3DS.</strong> ${guide.validation3ds}</p>`:''}`;
    banking.hidden = !guide.bankValidation;
    banking.querySelector('#guide-destination-group').hidden = portability.value!=='si';
    note.textContent = guide.portability ?? '';
  }
  form.addEventListener('change',event=>{
    if (event.target===institution) syncConditions();
    if (names.includes(event.target.name) || event.target===portability || event.target===destination || event.target===regime) render();
  });
  render();
}

