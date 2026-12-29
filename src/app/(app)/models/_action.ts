"use server";

import { runAction } from "@/lib/http/action-result";
import { deleteCatalogGroups, setCatalogGroupsActive } from "@/lib/models/bulk-catalog";
import { deleteModelGroups, loadModelReferences, setModelGroupsEnabled } from "@/lib/models/bulk-groups";
import {
  assignCatalogEntry,
  loadCatalog,
  refreshCatalog,
  setCatalogEntryActive,
  setCatalogGroupActive,
  setCatalogGroupAutoRoutes,
} from "@/lib/models/catalog";
import { createModelGroup, deleteModelGroup, loadModels, setModelGroupEnabled, updateModelGroup } from "@/lib/models/groups";
import { createTemplate, deleteTemplate, loadTemplates, updateTemplate } from "@/lib/models/templates";

export async function loadModelsAction(...args: Parameters<typeof loadModels>) {
  return runAction(() => loadModels(...args));
}

export async function createModelGroupAction(...args: Parameters<typeof createModelGroup>) {
  return runAction(() => createModelGroup(...args));
}

export async function updateModelGroupAction(...args: Parameters<typeof updateModelGroup>) {
  return runAction(() => updateModelGroup(...args));
}

export async function setModelGroupEnabledAction(...args: Parameters<typeof setModelGroupEnabled>) {
  return runAction(() => setModelGroupEnabled(...args));
}

export async function deleteModelGroupAction(...args: Parameters<typeof deleteModelGroup>) {
  return runAction(() => deleteModelGroup(...args));
}

export async function loadModelReferencesAction(...args: Parameters<typeof loadModelReferences>) {
  return runAction(() => loadModelReferences(...args));
}

export async function setModelGroupsEnabledAction(...args: Parameters<typeof setModelGroupsEnabled>) {
  return runAction(() => setModelGroupsEnabled(...args));
}

export async function deleteModelGroupsAction(...args: Parameters<typeof deleteModelGroups>) {
  return runAction(() => deleteModelGroups(...args));
}

export async function setCatalogGroupsActiveAction(...args: Parameters<typeof setCatalogGroupsActive>) {
  return runAction(() => setCatalogGroupsActive(...args));
}

export async function deleteCatalogGroupsAction(...args: Parameters<typeof deleteCatalogGroups>) {
  return runAction(() => deleteCatalogGroups(...args));
}

export async function loadCatalogAction(...args: Parameters<typeof loadCatalog>) {
  return runAction(() => loadCatalog(...args));
}

export async function refreshCatalogAction(...args: Parameters<typeof refreshCatalog>) {
  return runAction(() => refreshCatalog(...args));
}

export async function setCatalogGroupActiveAction(...args: Parameters<typeof setCatalogGroupActive>) {
  return runAction(() => setCatalogGroupActive(...args));
}

export async function setCatalogGroupAutoRoutesAction(...args: Parameters<typeof setCatalogGroupAutoRoutes>) {
  return runAction(() => setCatalogGroupAutoRoutes(...args));
}

export async function setCatalogEntryActiveAction(...args: Parameters<typeof setCatalogEntryActive>) {
  return runAction(() => setCatalogEntryActive(...args));
}

export async function assignCatalogEntryAction(...args: Parameters<typeof assignCatalogEntry>) {
  return runAction(() => assignCatalogEntry(...args));
}

export async function loadTemplatesAction(...args: Parameters<typeof loadTemplates>) {
  return runAction(() => loadTemplates(...args));
}

export async function createTemplateAction(...args: Parameters<typeof createTemplate>) {
  return runAction(() => createTemplate(...args));
}

export async function updateTemplateAction(...args: Parameters<typeof updateTemplate>) {
  return runAction(() => updateTemplate(...args));
}

export async function deleteTemplateAction(...args: Parameters<typeof deleteTemplate>) {
  return runAction(() => deleteTemplate(...args));
}
