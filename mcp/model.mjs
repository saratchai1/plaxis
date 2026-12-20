import { z } from 'zod';
import { createAdvancedProject, ADVANCED_SCHEMA } from '../web/soil3d/advanced-project.mjs';

export const key = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,59}$/);
const name = z.string().trim().min(1).max(120);
const numeric = keys => Object.fromEntries(keys.map(k => [k,z.number()]));
const sample = createAdvancedProject();
export const geometry = z.strictObject(numeric(Object.keys(sample.geometry)));
export const loads = z.strictObject(numeric(Object.keys(sample.loads)));
export const permeability = z.strictObject(numeric(['kx','ky','kz']));
export const material = z.strictObject({
  id:key, name, color:z.string().regex(/^#[0-9a-fA-F]{6}$/),
  strengthBasis:z.enum(['effective','undrained']),
  ...numeric(['E','nu','gammaDry','gammaSat','c','phi','su','K0','psi']),
  ...permeability.shape, constitutiveModel:z.literal('linear-elastic').optional(),
});
export const layer = z.strictObject({id:key, name, materialId:key, bottomElevation:z.number()});
export const levels = z.strictObject(numeric(['riverLevel','groundwaterLevel']));
export const phase = z.strictObject({
  id:key, label:name, parentId:key.nullable(), enabled:z.boolean(),
  ...levels.shape, ...numeric(['rockFactor','surchargeFactor']),
});
export const density = z.enum(['coarse','standard','fine']);
export const tetra = z.enum(['tet4','tet10']);
export const projectSchema = z.strictObject({
  schemaVersion:z.literal(ADVANCED_SCHEMA), name:z.string().max(160),
  geometry, loads, water:z.strictObject(numeric(Object.keys(sample.water))),
  initial:z.strictObject(numeric(Object.keys(sample.initial))),
  materials:z.array(material.extend({
    sourceValues:z.unknown().optional(), provenance:z.unknown().optional(),
  })).min(1).max(16),
  layers:z.array(layer).min(1).max(8), phases:z.array(phase).min(1).max(12),
  analysis:z.strictObject({mesh:density, elementType:tetra, tolerance:z.number(), maxIterations:z.int()}),
  basis:z.strictObject({
    layering:z.enum(['illustrative-horizontal','user-specified-horizontal']),
    calibration:z.literal('unverified'), notes:z.string().max(8000),
  }),
});
