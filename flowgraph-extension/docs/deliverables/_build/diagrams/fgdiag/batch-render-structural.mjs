import { allStructuralSpecs } from './specs/all_structural_specs.mjs';
import { renderDagreDiagram } from './render.mjs';

async function main() {
  console.log(`Starting render for ${allStructuralSpecs.length} structural architecture diagrams...`);
  for (const spec of allStructuralSpecs) {
    try {
      const res = await renderDagreDiagram(spec);
      console.log(`✓ ${spec.name} successfully rendered (${res.width}x${res.height})`);
    } catch (err) {
      console.error(`✗ Failed to render ${spec.name}:`, err);
      process.exitCode = 1;
    }
  }
  console.log('All structural architecture diagrams processed.');
}

main();
