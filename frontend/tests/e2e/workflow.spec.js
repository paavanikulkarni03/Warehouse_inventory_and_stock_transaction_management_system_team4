const { test, expect } = require('@playwright/test');

test.describe('Hubballi Warehouse IMS End-to-End Customer Flow', () => {
  test('customer registers, searches product, adds to cart, and checks out COD in Hubballi', async ({ page }) => {
    const uniqueEmail = `e2e.${Date.now()}@hubballi.test`;
    const password = process.env.E2E_TEST_PASSWORD || `TestPass@${Date.now()}`;

    await page.goto('/register');
    await page.getByLabel(/Full Name/i).fill('E2E Hubballi Customer');
    await page.getByLabel(/Email/i).fill(uniqueEmail);
    await page.getByLabel(/Password/i).fill(password);
    await page.getByRole('button', { name: /Register/i }).click();

    await expect(page.getByText(/Hubballi Oil Product Catalogue/i)).toBeVisible();
    await page.getByRole('button', { name: /Add to Cart/i }).first().click();
    await page.getByRole('link', { name: /Cart \(/i }).click();
    await page.getByRole('button', { name: /Proceed to Checkout/i }).click();

    await page.getByLabel(/Full Delivery Address/i).fill('Vidyanagar Cross, Hubballi, Karnataka');
    await page.getByRole('button', { name: /Place COD Order/i }).click();

    await expect(page.getByText(/Order Confirmation #/i)).toBeVisible();
  });
});
