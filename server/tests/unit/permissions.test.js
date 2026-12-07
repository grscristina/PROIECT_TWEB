// U-05 din docs/testing.md §4: tabelul de adevăr al permisiunilor (requirements.md §4).
import { describe, expect, it } from 'vitest';
import { ACTOR_RELATIONS } from '../../src/services/stateMachine.js';
import { canEdit, canShare, canView, relationTo } from '../../src/services/permissions.js';

const OWNER = 7;
const member = { userId: 8, orgId: 1, role: 'member' };
const owner = { ...member, userId: OWNER };
const admin = { ...member, userId: 9, role: 'admin' };
const privateDoc = { orgId: 1, ownerId: OWNER, visibility: 'private' };
const orgDoc = { ...privateDoc, visibility: 'org' };
const foreign = (ctx) => ({ ...ctx, orgId: 2 });

describe('U-05: relația, vizualizare / editare / partajare', () => {
  it.each([
    // cine, ctx, document, partajare, relație, vede, editează, partajează
    ['admin, document privat', admin, privateDoc, null, 'admin', true, true, true],
    ['proprietar', owner, privateDoc, null, 'owner', true, true, true],
    ['membru, fără partajare, privat', member, privateDoc, null, null, false, false, false],
    ['membru, fără partajare, visibility org', member, orgDoc, null, 'viewer', true, false, false],
    ['membru, share read, privat', member, privateDoc, 'read', 'viewer', true, false, false],
    ['membru, share edit, privat', member, privateDoc, 'edit', 'editor', true, true, false],
    ['membru, share edit, visibility org', member, orgDoc, 'edit', 'editor', true, true, false],
    ['proprietar cu share read: rămâne proprietar', owner, privateDoc, 'read', 'owner', true, true, true],
    ['admin din altă organizație', foreign(admin), orgDoc, 'edit', null, false, false, false],
    ['membru din altă organizație', foreign(member), orgDoc, 'edit', null, false, false, false],
    ['același userId, altă organizație', foreign(owner), privateDoc, null, null, false, false, false],
  ])('%s', (_, ctx, document, share, relation, view, edit, shareRight) => {
    const actual = relationTo(ctx, document, share);
    expect(actual).toBe(relation);
    expect([canView(actual), canEdit(actual), canShare(actual)]).toEqual([view, edit, shareRight]);
  });

  it('relațiile sunt cele acceptate de mașina de stări', () => {
    const relations = [
      relationTo(admin, privateDoc), relationTo(owner, privateDoc),
      relationTo(member, privateDoc, 'edit'), relationTo(member, orgDoc),
    ];
    expect(relations).toEqual(ACTOR_RELATIONS);
  });
});
