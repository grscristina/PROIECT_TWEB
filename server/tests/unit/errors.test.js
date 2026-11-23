// U-09 din docs/testing.md §4: format unic de eroare, fără detalii interne.
import { describe, expect, it, vi } from 'vitest';
import { AppError, badRequest, conflict, forbidden, notFound, unauthenticated } from '../../src/errors.js';
import { createErrorHandler, routeNotFound } from '../../src/middleware/errorHandler.js';

function mockRes() {
  const res = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
}

describe('fabrici de erori', () => {
  it.each([
    [badRequest('x'), 400, 'VALIDATION_ERROR'],
    [unauthenticated(), 401, 'UNAUTHENTICATED'],
    [forbidden(), 403, 'FORBIDDEN'],
    [notFound(), 404, 'NOT_FOUND'],
    [conflict('LAST_ADMIN', 'x'), 409, 'LAST_ADMIN'],
  ])('%#: status %i, cod %s', (error, status, code) => {
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ status, code });
  });
});

describe('errorHandler', () => {
  it('AppError → statusul și corpul ei', () => {
    const res = mockRes();
    createErrorHandler()(badRequest('Titlu lipsă.', [{ field: 'title' }]), {}, res, () => {});
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: { code: 'VALIDATION_ERROR', message: 'Titlu lipsă.', details: [{ field: 'title' }] },
    });
  });

  it('JSON invalid → 400', () => {
    const res = mockRes();
    createErrorHandler()({ type: 'entity.parse.failed' }, {}, res, () => {});
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('corp prea mare → 413', () => {
    const res = mockRes();
    createErrorHandler()({ type: 'entity.too.large' }, {}, res, () => {});
    expect(res.status).toHaveBeenCalledWith(413);
    expect(res.json.mock.calls[0][0].error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('eroare neprevăzută → 500 INTERNAL, fără mesajul sau stack-ul original', () => {
    const res = mockRes();
    const log = vi.fn();
    const secret = new Error('SQLITE_ERROR: no such column passwordHash at /srv/app/x.js');
    createErrorHandler(log)(secret, {}, res, () => {});
    expect(log).toHaveBeenCalledWith(secret);
    expect(res.status).toHaveBeenCalledWith(500);
    const sent = JSON.stringify(res.json.mock.calls[0][0]);
    expect(sent).toContain('INTERNAL');
    expect(sent).not.toMatch(/SQLITE|passwordHash|\/srv/);
  });

  it('logger-ul implicit este console.error', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    createErrorHandler()(new Error('x'), {}, mockRes(), () => {});
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });

  it('routeNotFound transmite 404 mai departe', () => {
    const next = vi.fn();
    routeNotFound({}, {}, next);
    expect(next.mock.calls[0][0]).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});
