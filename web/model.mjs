// The exact profile prevents importing a changed boundary or unit silently.
export function columnModel(parameters) {
  const {thickness_m:H,E_Pa,nu,k_m_s,surcharge_Pa,duration_s}=parameters;
  if (Object.keys(parameters).length!==6 ||
    ![H,E_Pa,nu,k_m_s,surcharge_Pa,duration_s].every(x=>Number.isFinite(x)&&x>0) ||
    nu>=.499 || duration_s<1 || duration_s>3.16e9)
    throw Error('Invalid SI column parameters or unsupported range');
  return {
    schema:'geoflow.model/1',profile:'confined-column',units:'m N Pa s', axes:'X,Y up,Z',
    parameters:{thickness_m:H,E_Pa,nu,k_m_s,surcharge_Pa,duration_s},
    geometry:{size_m:[1,H,1]}, materials:[{law:'saturated linear Biot',E_Pa,nu,k_m_s,
      assumed:{alpha:.9,storage_per_Pa:2e-8,water_N_m3:9810}}],
    boundaries:{sides:'normal roller, sealed',base:'normal roller, sealed',top:'drained after instantaneous load'},
    initial:'zero excess pressure and stress increment before step', stages:[{duration_s,surcharge_Pa}],
    analysis:'backward Euler, small strain', mesh:{elements:'Tet10/Tet4',layers:[8,16,16],maxStep_s:[duration_s/100,duration_s/100,duration_s/200]},
    observations:[{surface:'top',reduction:'area average',quantity:'settlement_m',positive:'down'}]
  };
}
function canonical(o) {
  if (!o || typeof o!=='object') return JSON.stringify(o);
  if (Array.isArray(o)) return '['+o.map(canonical).join(',')+']';
  return '{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+canonical(o[k])).join(',')+'}';
}
export function validateModel(model) {
  const expected=columnModel(model.parameters);
  if(canonical(model)!==canonical(expected)) throw Error('Unsupported model change or unit mismatch');
  return expected;
}
export function dispatch(model, adapters) {
  const input=validateModel(model), solver=adapters.get(input.profile);
  if(!solver) throw Error('UNSUPPORTED_CAPABILITY');
  return solver(input);
}
