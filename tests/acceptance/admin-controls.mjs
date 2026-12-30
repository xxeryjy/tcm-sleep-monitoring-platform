import assert from 'node:assert/strict';

export async function 选择后台选项(定位, 值) {
  const 页面 = 定位.page();
  const 控件 = 定位.and(页面.getByRole('combobox'));
  await 控件.waitFor();
  const 原生下拉 = await 控件.evaluate((元素) => 元素.tagName === 'SELECT');
  if (原生下拉) return 控件.selectOption(值);
  if (await 控件.getAttribute('aria-expanded') !== 'true') await 控件.press('ArrowDown');
  const 列表编号 = await 控件.getAttribute('aria-controls');
  assert.ok(列表编号, '下拉控件应指向选项列表');
  const 选项 = 页面.locator(`[id=${JSON.stringify(列表编号)}]`).getByRole('option').and(
    页面.locator(`[data-admin-option=${JSON.stringify(String(值))}]`),
  );
  await 选项.click();
}

export async function 输入后台日期(控件, 值) {
  await 控件.fill(值);
  await 控件.press('Enter');
}
