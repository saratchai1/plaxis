import {solveColumn} from './column-solve.mjs';
self.onmessage = ({data}) => {
  try { self.postMessage(solveColumn(data)); }
  catch (error) { self.postMessage({error:error.message}); }
};
