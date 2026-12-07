import request from 'supertest';
import { config } from '../src/config/env.js';
import { TEST_PASSWORD } from './fixtures/seed.js';

/**
 * „Loghează-te ca X”: agent Supertest cu cookie-ul de sesiune și antetul `Origin`
 * (cerut de checkOrigin la POST/PATCH/DELETE) puse automat pe fiecare cerere.
 *
 *   const ana = await loginAs(app, orgA.member1.email);
 *   const res = await ana.get('/api/auth/me');
 */
export async function loginAs(app, email, password = TEST_PASSWORD) {
  const agent = request.agent(app).set('Origin', config.clientOrigin);
  const res = await agent.post('/api/auth/login').send({ email, password });
  if (res.status !== 200) {
    throw new Error(`loginAs(${email}) a eșuat: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return agent;
}
