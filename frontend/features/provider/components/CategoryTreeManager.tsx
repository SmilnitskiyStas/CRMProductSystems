"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { Btn } from "@/components/ui/Btn";
import { Modal } from "@/components/ui/Modal";
import { StatusPill } from "@/components/ui/StatusPill";
import type { PlatformCategoryDto } from "../types";
import { useDeleteCategory } from "../hooks/useProviderCategories";
import { buildChildrenMap } from "../lib/categoryTree";

interface Props {
  categories: PlatformCategoryDto[];
  onEdit: (category: PlatformCategoryDto) => void;
  onAddSub: (parentId: string) => void;
}

export function CategoryTreeManager({ categories, onEdit, onAddSub }: Props) {
  const t = useTranslations("Dashboard.providerCategories");
  const tBusinessTypes = useTranslations("Dashboard.provider.businessTypes");
  const deleteCategory = useDeleteCategory();

  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [pendingDelete, setPendingDelete] = useState<PlatformCategoryDto | null>(null);

  const childrenByParent = useMemo(() => buildChildrenMap(categories), [categories]);
  const roots = childrenByParent.get(null) ?? [];

  function toggle(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    try {
      await deleteCategory.mutateAsync(pendingDelete.id);
      toast.success(t("toasts.deleted"));
      setPendingDelete(null);
    } catch (err) {
      toast.error((err as Error)?.message ?? t("toasts.error"));
      setPendingDelete(null);
    }
  }

  function renderRow(category: PlatformCategoryDto, depth: number): React.ReactNode {
    const children = childrenByParent.get(category.id) ?? [];
    const isExpanded = expanded.has(category.id);
    return (
      <div key={category.id}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            minHeight: 42,
            padding: "4px 8px",
            paddingLeft: 8 + depth * 22,
            borderBottom: "1px solid #161B26",
          }}
        >
          {children.length > 0 ? (
            <button
              type="button"
              onClick={() => toggle(category.id)}
              aria-label={isExpanded ? t("collapse") : t("expand")}
              style={{ display: "flex", padding: 2, border: 0, background: "transparent", color: "var(--text-secondary)", cursor: "pointer" }}
            >
              {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button>
          ) : (
            <span style={{ width: 19, flexShrink: 0 }} />
          )}

          <span style={{ color: category.isActive ? "#E8EDF5" : "var(--text-secondary)", fontSize: 13, fontWeight: 500 }}>
            {category.name}
          </span>

          <span style={{ color: "hsl(var(--muted-foreground))", fontSize: 11 }}>
            {t("itemCountBadge", { count: category.itemCount })}
          </span>

          {!category.isActive && (
            <StatusPill bg="#111827" text="#9CA3AF" style={{ fontSize: 10, padding: "1px 7px" }}>
              {t("inactivePill")}
            </StatusPill>
          )}

          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {category.businessTypes.map((bt) => (
              <StatusPill key={bt} bg="#0F1F3D" text="#93C5FD" style={{ fontSize: 10, padding: "1px 7px", fontWeight: 400 }}>
                {tBusinessTypes.has(bt) ? tBusinessTypes(bt) : bt}
              </StatusPill>
            ))}
            {category.businessTypes.length === 0 && (
              <span style={{ color: "hsl(var(--muted-foreground))", fontSize: 10 }}>{t("allBusinessTypes")}</span>
            )}
          </div>

          <div style={{ marginLeft: "auto", display: "flex", gap: 4 }}>
            <IconButton title={t("addSubCategory")} onClick={() => onAddSub(category.id)}>
              <Plus size={14} />
            </IconButton>
            <IconButton title={t("edit")} onClick={() => onEdit(category)}>
              <Pencil size={13} />
            </IconButton>
            <IconButton title={t("delete")} danger onClick={() => setPendingDelete(category)}>
              <Trash2 size={13} />
            </IconButton>
          </div>
        </div>

        {isExpanded && children.map((child) => renderRow(child, depth + 1))}
      </div>
    );
  }

  return (
    <>
      <div
        style={{
          background: "#0D1117",
          border: "1px solid #1F2937",
          borderRadius: 12,
          overflow: "hidden",
        }}
      >
        {roots.length === 0 ? (
          <div style={{ padding: "32px 20px", color: "hsl(var(--muted-foreground))", fontSize: 13, textAlign: "center" }}>
            {t("empty")}
          </div>
        ) : (
          roots.map((root) => renderRow(root, 0))
        )}
      </div>

      {pendingDelete && (
        <>
          <Modal title={t("deleteDialog.title")} onClose={() => setPendingDelete(null)} width={420}>
            <p style={{ color: "var(--text-secondary)", fontSize: 13, margin: "0 0 20px" }}>
              {t("deleteDialog.body", { name: pendingDelete.name })}
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <Btn type="button" variant="ghost" onClick={() => setPendingDelete(null)}>
                {t("deleteDialog.cancel")}
              </Btn>
              <Btn type="button" variant="danger" onClick={confirmDelete} disabled={deleteCategory.isPending}>
                {deleteCategory.isPending ? t("deleteDialog.deleting") : t("deleteDialog.confirm")}
              </Btn>
            </div>
          </Modal>
        </>
      )}
    </>
  );
}

function IconButton({
  children,
  title,
  onClick,
  danger,
}: {
  children: React.ReactNode;
  title: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 28,
        height: 28,
        borderRadius: 7,
        background: "transparent",
        border: "1px solid #1F2937",
        color: danger ? "#F87171" : "var(--text-secondary)",
        cursor: "pointer",
      }}
    >
      {children}
    </button>
  );
}
