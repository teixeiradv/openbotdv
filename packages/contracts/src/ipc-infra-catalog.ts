import { isBoundedString } from "./ipc-bounded-values";
import { isBoolean, isDynamicRecord, isNumber } from "./runtime-values";

const TEXT_LIMIT = 4_000;
const LIST_LIMIT = 200;

export interface InfraCatalogStack {
  name: string;
  components: string[];
  whenToUse: string;
}

export interface InfraCatalogRepo {
  fullName: string;
  url: string;
  stars: number;
  license: string;
  pushedAt: string;
  summary: string;
  stack: string;
}

export interface InfraCatalogTeamRole {
  id: string;
  name: string;
  lead: boolean;
  instructions: string;
}

export interface InfraCatalogType {
  id: string;
  name: string;
  description: string;
  stacks: InfraCatalogStack[];
  repos: InfraCatalogRepo[];
  hosting: string[];
  team: InfraCatalogTeamRole[];
  searchQuery: string;
}

export interface InfraCatalog {
  version: number;
  generatedAt: string;
  types: InfraCatalogType[];
}

function isText(value: unknown): value is string {
  return isBoundedString(value, TEXT_LIMIT);
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= LIST_LIMIT && value.every(isText);
}

function listOf<T>(value: unknown, guard: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.length <= LIST_LIMIT && value.every(guard);
}

function isInfraCatalogStack(value: unknown): value is InfraCatalogStack {
  return isDynamicRecord(value) && isText(value.name) && isTextList(value.components) && isText(value.whenToUse);
}

function isInfraCatalogRepo(value: unknown): value is InfraCatalogRepo {
  return (
    isDynamicRecord(value) &&
    isText(value.fullName) &&
    isText(value.url) &&
    isNumber(value.stars) &&
    isText(value.license) &&
    isText(value.pushedAt) &&
    isText(value.summary) &&
    isText(value.stack)
  );
}

function isInfraCatalogTeamRole(value: unknown): value is InfraCatalogTeamRole {
  return (
    isDynamicRecord(value) &&
    isText(value.id) &&
    isText(value.name) &&
    isBoolean(value.lead) &&
    isText(value.instructions)
  );
}

function isInfraCatalogType(value: unknown): value is InfraCatalogType {
  return (
    isDynamicRecord(value) &&
    isText(value.id) &&
    isText(value.name) &&
    isText(value.description) &&
    listOf(value.stacks, isInfraCatalogStack) &&
    listOf(value.repos, isInfraCatalogRepo) &&
    isTextList(value.hosting) &&
    listOf(value.team, isInfraCatalogTeamRole) &&
    isText(value.searchQuery)
  );
}

export function isInfraCatalog(value: unknown): value is InfraCatalog {
  return (
    isDynamicRecord(value) &&
    isNumber(value.version) &&
    isText(value.generatedAt) &&
    listOf(value.types, isInfraCatalogType)
  );
}
