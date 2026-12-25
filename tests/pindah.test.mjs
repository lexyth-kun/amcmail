import test from 'node:test';
import assert from 'node:assert/strict';
import { merge } from '../public/js/pindah.js';

test('kunci 2FA lama ditambahkan tanpa menimpa yang sudah ada di alamat baru', () => {
  const now = [{ secret: 'AAA', label: 'baru' }];
  assert.deepEqual(merge(now, [{ secret: 'AAA', label: 'lama' }, { secret: 'BBB' }, { secret: 'BBB' }, { secret: 5 }, null], 'secret'), [{ secret: 'AAA', label: 'baru' }, { secret: 'BBB' }]);
  assert.deepEqual(merge(now, 'rusak', 'secret'), now);
});
