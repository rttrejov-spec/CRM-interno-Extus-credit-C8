import {employmentByInstitution,productLabels,regimeLabels,imssRegimeFor} from './guia-credito.js';

export const stages = ['Conversación inicial','Seguimiento','En espera del cliente','En proceso',
  'Rechazado','Aprobado'];
export const retiredStages = new Set(['Número equivocado','Buzón de voz']);
const labels = {'En espera del cliente':'En espera de respuesta',Rechazado:'Cancelado'};
export const stageLabel = stage => labels[stage] ?? stage;
export const terminal = stage => ['Rechazado','Aprobado'].includes(stage);
export const stageOf = (record = {}) => record?.workflow_status ??
  ({'Pre Aprobada':'En proceso',Rechazado:'Rechazado'}[record?.status] ?? 'Seguimiento');

const months = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const states = ['Aguascalientes','Baja California','Baja California Sur','Campeche','Chiapas','Chihuahua','Ciudad de México','Coahuila','Colima','Durango','Estado de México','Guanajuato','Guerrero','Hidalgo','Jalisco','Michoacán','Morelos','Nayarit','Nuevo León','Oaxaca','Puebla','Querétaro','Quintana Roo','San Luis Potosí','Sinaloa','Sonora','Tabasco','Tamaulipas','Tlaxcala','Veracruz','Yucatán','Zacatecas','Nacido en el extranjero'];
const institutions = ['ISSSTE','IMSS','PEMEX','CFE','SEP'];

export function parseBirthDate(dayText, monthText, yearText) {
  const monthValue = monthText.trim().toLowerCase();
  const month = /^\d{1,2}$/.test(monthValue) ? Number(monthValue) :
    monthValue==='setiembre' ? 9 : months.indexOf(monthValue)+1;
  const day = Number(dayText);
  const year = Number(yearText);
  if (!/^\d{1,2}$/.test(dayText) || !/^\d{4}$/.test(yearText) || year<1900 || month<1 || month>12 || day<1 || day>31) {
    throw new Error('Escribe una fecha válida. Puedes usar 9 o septiembre para el mes.');
  }
  const candidate = new Date(Date.UTC(year,month-1,day));
  if (candidate.getUTCMonth()!==month-1 || candidate.getUTCDate()!==day || candidate>new Date()) {
    throw new Error('La fecha de nacimiento debe existir y no puede ser futura.');
  }
  return candidate.toISOString().slice(0,10);
}

export function fields(record, escape, canChangeClosed=false,amountFields='') {
  const r = record ?? {};
  const [year='',month='',day=''] = (r.birth_date ?? '').split('-');
  const select = (label,name,items,value,disabled=false,display=item=>item,currentOnly=false) => `<label>${label}<select name="${name}" required ${disabled?'disabled':''}>
    <option value="">Selecciona</option>
    ${currentOnly?`<option value="${escape(value)}" selected hidden>Etiqueta anterior</option>`:''}
    ${items.map(item=>`<option value="${escape(item)}" ${item===value?'selected':''}>${escape(display(item))}</option>`).join('')}
  </select></label>`;
  const phone = r.phone ?? (/^[0-9]{10}$/.test(r.reference ?? '') ? r.reference : '');
  const previousInstitution = institutions.find(item=>item===r.satellite);
  const regime = imssRegimeFor(r.institution ?? previousInstitution,r.employment_condition);
  const stage = record ? stageOf(record) : 'Seguimiento';
  const locked = terminal(stage) && !canChangeClosed;
  return `
    <label>Número telefónico a 10 dígitos<input name="phone" type="tel" inputmode="numeric" pattern="[0-9]{10}" title="Escribe exactamente 10 dígitos" value="${escape(phone)}" required></label>
    ${select('Trabajador o extrabajador de','institution',institutions,r.institution ?? previousInstitution)}
    <label>Condición laboral<select name="employment_condition" data-original="${escape(r.employment_condition)}" required>
      <option value="${escape(r.employment_condition ?? '')}">${escape(r.employment_condition ?? 'Selecciona')}</option>
    </select></label>
    <label>Régimen IMSS<select name="pension_regime" disabled>
      <option value="">Por confirmar</option>
      ${Object.entries(regimeLabels).map(([value,label])=>`<option value="${value}" ${regime===value?'selected':''}>${label}</option>`).join('')}
    </select></label>
    <label>Tipo de crédito<select name="credit_type">
      <option value="">Por definir</option>
      ${Object.entries(productLabels).map(([id,label])=>`<option value="${id}" ${id===r.credit_type?'selected':''}>${label}</option>`).join('')}
    </select></label>
    <label>Nombre completo<input name="full_name" class="uppercase-input" maxlength="160" value="${escape(r.full_name)}" required></label>
    ${select('Estado de nacimiento','birth_state',states,r.birth_state)}
    <fieldset class="birth-fields"><legend>Fecha de nacimiento</legend><div class="excel-grid">
      <label>Día<input name="birth_day" inputmode="numeric" placeholder="DD" maxlength="2" value="${escape(day)}" required></label>
      <label>Mes<input name="birth_month" placeholder="MM o nombre" maxlength="12" value="${escape(month)}" required></label>
      <label>Año<input name="birth_year" inputmode="numeric" placeholder="AAAA" maxlength="4" value="${escape(year)}" required></label>
    </div></fieldset>
    <label>NSS o matrícula<input name="employee_number" maxlength="80" value="${escape(r.employee_number)}" required></label>
    ${select('Etiqueta','workflow_status',stages,stage,locked,stageLabel,retiredStages.has(stage))}
    ${amountFields}
    ${locked?'<p>Este registro está cerrado.</p>':terminal(stage)?'<p>Como Administrador, puedes cambiar la etiqueta de este lead cerrado.</p>':''}
    <aside id="credit-guide" class="credit-guide" aria-label="Guía para el agente" aria-live="polite"></aside>
  `;
}

export function recordPayload(values, record) {
  const {phone,institution,birth_state} = values;
  const employment_condition = values.employment_condition ||
    (institution===record?.institution ? record.employment_condition : '');
  if (!/^[0-9]{10}$/.test(phone)) throw new Error('Escribe exactamente 10 dígitos, sin prefijo ni espacios.');
  const historical = institution===record?.institution && employment_condition===record?.employment_condition;
  if (!employmentByInstitution[institution]?.includes(employment_condition) && !historical) {
    throw new Error('Selecciona una condición laboral del catálogo de esa institución.');
  }
  const full_name = values.full_name.trim().toLocaleUpperCase('es-MX');
  const employee_number = values.employee_number.trim();
  if (!full_name || !employee_number) throw new Error('Completa el nombre y el NSS o matrícula.');
  return {
    phone,institution,employment_condition,full_name,birth_state,employee_number,
    pension_regime:imssRegimeFor(institution,employment_condition),
    credit_type:Object.hasOwn(productLabels,values.credit_type) ? values.credit_type : null,
    birth_date:parseBirthDate(values.birth_day,values.birth_month,values.birth_year),
    workflow_status:values.workflow_status ?? stageOf(record)
  };
}
