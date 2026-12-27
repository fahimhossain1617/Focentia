import type { ComponentType } from 'react';
// Lets TypeScript pages use the .jsx component without type errors.
declare const DotGrid: ComponentType<Record<string, unknown>>;
export default DotGrid;
