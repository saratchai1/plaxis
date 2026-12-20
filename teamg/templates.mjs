/** Header-only UTF-8 templates. This deliberately accepts a strict CSV subset. */
import { mkdir,writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const fields = {
  borelogs:'borehole_id,easting_m,northing_m,ground_m,top_depth_m,base_depth_m,soil_code',
  spt:'borehole_id,depth_m,blows,penetration_mm,energy_percent',
  cptu:'sounding_id,depth_m,qc_kPa,fs_kPa,u2_kPa',
  laboratory:'sample_id,depth_m,test_code,parameter,number,unit',
  soils:'material_id,E_kPa,nu,c_kPa,phi_deg,gammaSat_kN_m3,kx_m_s,ky_m_s,kz_m_s',
  inclinometer:'instrument_id,time_utc,depth_m,dx_mm,dy_mm',
  settlement:'instrument_id,time_utc,settlement_down_mm',
  piezometer:'instrument_id,time_utc,tip_m,pressure_kPa',
  groundwater:'instrument_id,time_utc,head_m',
  construction:'phase_id,start_utc,end_utc,operation,number,unit'
};
export const templates = Object.fromEntries(Object.entries(fields).map(([kind,header]) =>
  [kind,'case_id,source_id,crs,vertical_datum,'+header]));

export function readRecords(kind,csv) {
  const [header,...rows] = csv.trimEnd().split(/\r?\n/);
  if (!Object.hasOwn(templates,kind) || header!==templates[kind]) throw Error('Template or unit mismatch');
  const keys = header.split(',');
  return rows.map((line,i)=>{
    const cells = line.split(',');
    const invalid = () => { throw Error('Invalid import, row '+(i+2)); };
    if(cells.length!==keys.length) invalid();
    const record = {};
    keys.forEach((key,j)=>{
      const value = cells[j].trim();
      if(!value) invalid();
      if(key.endsWith('_utc')) {
        if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)||!Number.isFinite(Date.parse(value))
            || new Date(value).toISOString().replace('.000Z','Z')!==value) invalid();
      } else if(key.endsWith('_id') || ['crs','vertical_datum','soil_code','test_code','parameter','unit','operation'].includes(key)) {
        if(!/^[\p{L}\p{M}\d][\p{L}\p{M}\d .:/_%-]*$/u.test(value)) invalid();
      } else {
        if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)||!Number.isFinite(Number(value))) invalid();
        record[key]=Number(value);
        return;
      }
      record[key]=value;
    });
    if(record.depth_m<0 || record.top_depth_m<0 || record.top_depth_m>=record.base_depth_m ||
       record.start_utc>record.end_utc) invalid();
    return record;
  });
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  await mkdir('teamg/templates',{recursive:true});
  for (const [key,header] of Object.entries(templates))
    await writeFile('teamg/templates/'+key+'.csv', header+'\n');
}
