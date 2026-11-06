import { allActivitySpecs } from './specs/all_activity_specs.mjs';
import { renderDagreDiagram } from './render.mjs';

async function main() {
  console.log(`Starting render for ${allActivitySpecs.length} activity diagrams...`);
  for (const spec of allActivitySpecs) {
    try {
      const res = await renderDagreDiagram(spec);
      console.log(`✓ ${spec.name} successfully rendered (${res.width}x${res.height})`);
    } catch (err) {
      console.error(`✗ Failed to render ${spec.name}:`, err);
      process.exitCode = 1;
    }
  }
  console.log('All activity diagrams processed.');
}

main();
