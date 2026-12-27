// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { announceToAll } from './changes.ts';
import { useLibraryChange } from './useLibraryChange.ts';

afterEach(() => vi.restoreAllMocks());
test('見えていない間の変更は、見えたときに1回だけ読み直す', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const reload = vi.fn();
  renderHook(() => useLibraryChange(reload));
  announceToAll(); announceToAll();
  await new Promise(ok => setTimeout(ok, 250));
  expect(reload).not.toHaveBeenCalled();
  hidden.mockReturnValue(false); document.dispatchEvent(new Event('visibilitychange'));
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  document.dispatchEvent(new Event('visibilitychange'));
  await new Promise(ok => setTimeout(ok, 200));
  expect(reload).toHaveBeenCalledTimes(1);
});
