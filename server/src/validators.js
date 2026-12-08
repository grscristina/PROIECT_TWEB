import { z } from 'zod';

/** Scheme zod folosite de mai multe rute. Cele specifice unei rute stau în fișierul ei. */

export const email = z
  .string('Emailul este obligatoriu.')
  .trim()
  .max(254, 'Emailul are maximum 254 de caractere.')
  .pipe(z.email('Emailul nu este valid.'));

// Parametrii din URL sunt text, de aceea `coerce`.
const positiveInt = (message) => z.coerce.number(message).int(message).min(1, message);

/** `/resursa/:id` */
export const idParams = z.object({ id: positiveInt('ID-ul trebuie să fie un număr întreg pozitiv.') });

/** `/documents/:id/versions/:n` */
export const versionParams = idParams.extend({ n: positiveInt('Numărul versiunii trebuie să fie un întreg pozitiv.') });

/** `?page=&pageSize=` pentru orice listă paginată. */
export const pagination = z.object({
  page: positiveInt('Pagina trebuie să fie un număr întreg, minimum 1.').default(1),
  pageSize: positiveInt('Dimensiunea paginii este între 1 și 100.')
    .max(100, 'Dimensiunea paginii este între 1 și 100.')
    .default(20),
});
