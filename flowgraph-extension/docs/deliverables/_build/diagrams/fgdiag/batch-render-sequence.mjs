import { allSequenceSpecs } from './specs/all_sequence_specs.mjs';
import { renderSequenceDiagram } from './render-sequence.mjs';

async function main() {
  console.log(`Starting render for ${allSequenceSpecs.length} sequence diagrams...`);
  for (const spec of allSequenceSpecs) {
    try {
      const res = await renderSequenceDiagram(spec);
      console.log(`✓ ${spec.name} successfully rendered (${res.width}x${res.height})`);
    } catch (err) {
      console.error(`✗ Failed to render ${spec.name}:`, err);
      process.exitCode = 1;
    }
  }
  console.log('All sequence diagrams processed.');
}

main();
