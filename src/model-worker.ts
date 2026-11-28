import { parentPort, workerData } from 'node:worker_threads';
import { setTimeout as wait } from 'node:timers/promises';
import { extract } from './extract.ts';
const { text, testDelay } = workerData as {text:string;testDelay:number};
if(testDelay) await wait(testDelay);
parentPort!.postMessage(extract(text));
