function binarySearch(sortedValues, target, compare) {
  if (!Array.isArray(sortedValues) || typeof compare !== 'function') {
    throw new TypeError('binarySearch requires an array and comparator.');
  }

  let low = 0;
  let high = sortedValues.length - 1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const comparison = compare(sortedValues[middle], target);
    if (comparison === 0) return middle;
    if (comparison < 0) low = middle + 1;
    else high = middle - 1;
  }

  return -1;
}

function normalizeName(value) {
  return String(value || '').trim().toLocaleLowerCase();
}

function binarySearchProduct(products, { productId, productName } = {}) {
  if (!Array.isArray(products)) {
    throw new TypeError('Products must be an array.');
  }

  const hasId = productId !== undefined && productId !== null && productId !== '';
  const hasName = productName !== undefined && productName !== null && productName !== '';
  if (hasId === hasName) {
    throw new TypeError('Provide exactly one of productId or productName.');
  }

  if (hasId) {
    const target = Number(productId);
    if (!Number.isInteger(target)) {
      throw new TypeError('productId must be an integer.');
    }
    const sorted = [...products].sort(
      (a, b) => Number(a.product_id) - Number(b.product_id)
    );
    const index = binarySearch(sorted, target, (product, id) =>
      Number(product.product_id) - id
    );
    return index >= 0 ? sorted[index] : null;
  }

  const target = normalizeName(productName);
  if (!target) {
    throw new TypeError('productName must not be empty.');
  }
  const sorted = [...products].sort((a, b) =>
    normalizeName(a.name).localeCompare(normalizeName(b.name))
  );
  const index = binarySearch(sorted, target, (product, name) =>
    normalizeName(product.name).localeCompare(name)
  );
  return index >= 0 ? sorted[index] : null;
}

module.exports = {
  binarySearch,
  binarySearchProduct,
};
