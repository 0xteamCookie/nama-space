export { runPipeline, readIndex, PIPELINE_VERSION, type RunOptions, type RunResult } from './pipeline.ts';
export { loadSpaceConfig, inferConfig } from './config.ts';
export { detectFloor } from './analysis/floor.ts';
export { detectWallAlignment } from './analysis/align.ts';
export { buildNavGrid } from './analysis/navgrid.ts';
