"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Btn } from "@/components/ui/Btn";
import { PageContainer } from "@/components/ui/PageContainer";
import { PageHeader } from "@/components/ui/PageHeader";
import { filterInputStyle } from "@/components/ui/fieldStyles";
import { Pagination } from "@/components/ui/Pagination";
import { ProductsTable } from "@/features/inventory/components/ProductsTable";
import { useDeleteProduct, useProductsPaged } from "@/features/inventory/hooks/useProducts";
import { useCategories } from "@/features/inventory/hooks/useCategories";
import { flattenTree, indentLabel } from "@/features/inventory/lib/categoryTree";
import { RangeFilter } from "@/components/ui/RangeFilter";
import type { ProductSortBy } from "@/features/inventory/types";

const PAGE_SIZE = 50;

export default function InventoryPage() {
  const t = useTranslations("Dashboard.inventory.page");
  const tCommon = useTranslations("Common");
  const router = useRouter();
  const pageHeaderRef = useRef<HTMLDivElement>(null);

  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [minPrice, setMinPrice] = useState<number | undefined>(undefined);
  const [maxPrice, setMaxPrice] = useState<number | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<ProductSortBy>("name");
  const [sortDescending, setSortDescending] = useState(false);

  // Debounced search (300ms), matching Customers' handleSearchInput pattern — `search` stays
  // the immediately-typed value bound to the input for instant UI feedback, `debouncedSearch`
  // is what actually reaches the query.
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => setDebouncedSearch(search), 300);
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, [search]);

  // Reset to page 1 whenever a filter/sort changes underneath the current page.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, categoryId, minPrice, maxPrice, sortBy, sortDescending]);

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    pageHeaderRef.current?.focus({ preventScroll: true });
    pageHeaderRef.current?.closest("main")?.scrollTo({ top: 0, behavior: "instant" });
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function handleSort(key: ProductSortBy) {
    if (key === sortBy) setSortDescending((d) => !d);
    else {
      // New column defaults to descending, matching the Stock/Receipts/Transfers/WriteOffs
      // precedent (StockTable's handleSort) — only the initial "name" default (set above) is
      // ascending, per the backend's own ItemSortKeys default-key convention.
      setSortBy(key);
      setSortDescending(true);
    }
  }

  const { data, isLoading, isError } = useProductsPaged({
    search: debouncedSearch || undefined,
    category_id: categoryId && categoryId !== "__none__" ? categoryId : undefined,
    uncategorized: categoryId === "__none__" ? true : undefined,
    min_price: minPrice,
    max_price: maxPrice,
    page,
    pageSize: PAGE_SIZE,
    sortBy,
    sortDescending,
  });
  const products = data?.items ?? [];
  const totalCount = data?.totalCount ?? 0;
  const totalPages = data?.totalPages ?? Math.ceil(totalCount / PAGE_SIZE);

  const { data: categories = [] } = useCategories();
  const categoryOptions = flattenTree(categories);

  const deleteProduct = useDeleteProduct();

  const handleDelete = (id: string) => {
    deleteProduct.mutate(id, {
      onSuccess: () => toast.success(t("toastDeleted")),
      onError: (err) => toast.error(err.message),
    });
  };

  if (isError) {
    return (
      <PageContainer>
        <div style={{ color: "#F87171", fontSize: 13 }}>{t("errorLoading")}</div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <div ref={pageHeaderRef} tabIndex={-1} aria-label={t("title")}>
        <PageHeader
          title={t("title")}
          subtitle={isLoading ? tCommon("loading") : t("count", { count: totalCount })}
          actions={
            <Btn icon={<Plus size={15} />} onClick={() => router.push("/inventory/new")}>
              {t("addButton")}
            </Btn>
          }
        />
      </div>

      {/* Filters */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <input
          type="text"
          placeholder={t("searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ ...filterInputStyle, width: 260 }}
        />

        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          style={{ ...filterInputStyle, cursor: "pointer" }}
        >
          <option value="">{t("allCategories")}</option>
          <option value="__none__">{t("uncategorized")}</option>
          {categoryOptions.map(({ category, depth }) => (
            <option key={category.id} value={category.id}>
              {indentLabel(category.name, depth)}
            </option>
          ))}
        </select>

        <RangeFilter
          min={minPrice}
          max={maxPrice}
          onChange={(next) => {
            setMinPrice(next.min);
            setMaxPrice(next.max);
          }}
          placeholder={t("priceRangeLabel")}
        />
      </div>

      {isLoading ? (
        <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 13 }}>{tCommon("loading")}</p>
      ) : (
        <>
          <ProductsTable
            products={products}
            onEdit={(product) => router.push(`/inventory/${product.id}/edit`)}
            onDelete={handleDelete}
            isDeleting={deleteProduct.isPending}
            sortBy={sortBy}
            sortDescending={sortDescending}
            onSort={handleSort}
          />
          <Pagination page={page} totalPages={totalPages} totalCount={totalCount} onPageChange={handlePageChange} />
        </>
      )}
    </PageContainer>
  );
}
