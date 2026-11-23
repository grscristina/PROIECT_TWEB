/**
 * Test de încărcare k6 (docs/capacity.md).
 *
 * STARE M1: scheletul rulează pe GET /api/health, ca să verifice nivelurile și pragurile.
 * În M2/M3 funcția default se înlocuiește cu mixul din capacity.md §2
 * (listare/căutare 40%, detaliu 25%, versiuni 10%, descărcare 15%, upload 7%, tranziții 3%),
 * cu login în setup() pentru utilizatori din toate cele 3 organizații.
 *
 * Rulare (server pornit în mod producție, după `npm run seed`):
 *   k6 run -e LEVEL=L1 load/k6-mix.js
 *   k6 run -e LEVEL=L2 -e BASE_URL=http://localhost:3000 load/k6-mix.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';

const LEVELS = {
  L1: 10,
  L2: 50,
  L3: 100,
};

const level = __ENV.LEVEL || 'L1';
const target = LEVELS[level];
if (!target) throw new Error(`LEVEL necunoscut: ${level}. Valori: ${Object.keys(LEVELS).join(', ')}`);

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

export const options = {
  scenarios: {
    [level]: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target },
        { duration: '2m', target },
        { duration: '10s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  // Obiectivele de serviciu din capacity.md §3. Rularea eșuează dacă nu sunt atinse.
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:read}': ['p(95)<300'],
    checks: ['rate==1'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'max'],
};

export default function () {
  const res = http.get(`${BASE_URL}/api/health`, { tags: { kind: 'read', endpoint: 'health' } });
  check(res, {
    'status 200': (r) => r.status === 200,
    'db ok': (r) => r.json('db') === 'ok',
  });
  sleep(1 + Math.random() * 2); // timp de gândire 1–3 s
}
