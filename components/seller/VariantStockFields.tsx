'use client';

import React from 'react';
import {
  listProductSizes,
  variantStockTotal,
  variantsForSizes,
  type ProductVariant,
} from '@/lib/products/variants';

export default function VariantStockFields({
  categorySpecificData,
  stock,
  onChange,
}: {
  categorySpecificData: Record<string, any>;
  stock: number;
  onChange: (next: { categorySpecificData: Record<string, any>; stock: number }) => void;
}) {
  const sizes = listProductSizes(categorySpecificData);
  if (!sizes.length) return null;

  const rows = variantsForSizes(sizes, categorySpecificData.variants || [], stock);
  const update = (size: string, patch: Partial<ProductVariant>) => {
    const next = rows.map((row) => (row.size === size ? { ...row, ...patch } : row));
    onChange({
      categorySpecificData: { ...categorySpecificData, variants: next },
      stock: variantStockTotal(next),
    });
  };

  return (
    <div className="mt-4 space-y-2 md:col-span-2">
      <p className="text-sm font-semibold text-gray-800">Quantity, price, and SKU per size</p>
      {rows.map((row) => (
        <div key={row.size} className="grid grid-cols-4 gap-2 items-center">
          <span className="text-sm font-bold">{row.size}</span>
          <input
            type="number"
            min={0}
            value={row.stock}
            onChange={(event) => update(row.size, { stock: Math.max(0, Number(event.target.value) || 0) })}
            className="px-2 py-2 border rounded-lg text-sm"
            placeholder="Qty"
          />
          <input
            type="number"
            min={0}
            value={row.price ?? ''}
            onChange={(event) =>
              update(row.size, { price: event.target.value === '' ? null : Number(event.target.value) })
            }
            className="px-2 py-2 border rounded-lg text-sm"
            placeholder="Price"
          />
          <input
            value={row.sku || ''}
            onChange={(event) => update(row.size, { sku: event.target.value })}
            className="px-2 py-2 border rounded-lg text-sm"
            placeholder="SKU"
          />
        </div>
      ))}
      <p className="text-xs text-gray-500">
        Leave price blank to use the product price. Total stock is the sum of size quantities.
      </p>
    </div>
  );
}
