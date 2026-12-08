import { beforeEach, expect, it } from 'vitest';
import { Organization } from '../../src/models/index.js';
import { writeTransaction } from '../../src/repositories/writeTransaction.js';

const create = (slug) => (transaction) => Organization.create({ name: slug, slug }, { transaction });

beforeEach(() => Organization.destroy({ where: {} }));

it('tranzacțiile rulează pe rând, în ordinea cererii', async () => {
  const events = [];
  const run = (name) =>
    writeTransaction(async (transaction) => {
      events.push(`start ${name}`);
      await create(name)(transaction);
      events.push(`stop ${name}`);
      return name;
    });
  expect(await Promise.all(['a', 'b', 'c'].map(run))).toEqual(['a', 'b', 'c']);
  expect(events).toEqual(['start a', 'stop a', 'start b', 'stop b', 'start c', 'stop c']);
});

it('o tranzacție eșuată este anulată, ajunge la apelant și nu le blochează pe următoarele', async () => {
  const failed = writeTransaction(async (transaction) => {
    await create('anulata')(transaction);
    throw new Error('oprit');
  });
  const next = writeTransaction(create('buna'));
  await expect(failed).rejects.toThrow('oprit');
  await next;
  expect((await Organization.findAll()).map((o) => o.slug)).toEqual(['buna']);
});
