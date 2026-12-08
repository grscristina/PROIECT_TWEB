import { sequelize } from '../models/index.js';

/**
 * Rulează o tranzacție de scriere, câte una pe rând. Se folosește în loc de `sequelize.transaction`.
 *
 * SQLite permite un singur scriitor. Fără rând, fiecare tranzacție își deschide conexiunea ei și
 * așteaptă blocând un fir din cele 4 ale Node.js. Când toate firele așteaptă, cea care ține
 * blocarea nu mai are fir ca să facă COMMIT, iar cererile expiră cu SQLITE_BUSY.
 *
 * Limită: rândul este în memorie, deci ordonează doar scrierile unui singur proces Node.js.
 * Nu se apelează din interiorul altei writeTransaction: ar aștepta la nesfârșit după ea însăși.
 *
 * @template T
 * @param {(transaction: import('sequelize').Transaction) => Promise<T>} work
 * @returns {Promise<T>}
 */
export function writeTransaction(work) {
  const result = last.then(() => sequelize.transaction(work));
  last = result.catch(() => {}); // o tranzacție eșuată nu le oprește pe următoarele
  return result;
}

let last = Promise.resolve();
