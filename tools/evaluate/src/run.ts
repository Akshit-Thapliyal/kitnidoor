import { readRoutes } from './archive.ts';
import { scoreTestDays } from './final.ts';
import { tune } from './tune.ts';

const archive = await readRoutes();
const { tripCount, dropped, chosen, wrongPlaces } = archive;
console.log(`${tripCount} trips read. Dropped:`, dropped);
console.log(`${chosen.length} routes take part, ${wrongPlaces} left out for wrong places.`);
if (process.argv.includes('--tune')) tune(archive);
else console.dir(scoreTestDays(archive), { depth: null });
