import type { Document, Schema } from 'mongoose';
import { AsyncLocalStorage } from 'node:async_hooks';

const documentSaveContext = new AsyncLocalStorage<string>();

export const MAX_CUSTODY_POLICY_HISTORY_ENTRIES = 100;

type HistoryEntry = {
  revision: number;
  actorId: unknown;
  action: string;
  reason: string;
  at: Date;
};

type HistoryDocument = Document & {
  history: HistoryEntry[];
  revision: number;
  isNew: boolean;
  isSelected(path: string): boolean;
};

type HistorySnapshot = {
  entries: string;
  businessRevision: number;
};

function serializeHistory(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  return JSON.stringify(value.map((entry: HistoryEntry) => ({
    revision: entry.revision,
    actorId: String(entry.actorId),
    action: entry.action,
    reason: entry.reason,
    at: entry.at instanceof Date ? entry.at.toISOString() : String(entry.at),
  })));
}

function remember(document: HistoryDocument) {
  const entries = document.isSelected('history')
    ? serializeHistory(document.history)
    : null;
  document.$locals.custodyPolicyHistorySnapshot = entries === null
    ? null
    : { entries, businessRevision: document.revision } satisfies HistorySnapshot;
}

/**
 * Installs Mongoose-level append-only history validation. This checks integrity,
 * not actor authorization; any future writer still needs its own scoped domain
 * authorization and transaction boundary.
 */
export function installCustodyPolicyHistoryIntegrity(schema: Schema, advancesBusinessRevision: boolean) {
  schema.post('init', function (document) {
    remember(document as unknown as HistoryDocument);
  });
  schema.post('save', function (document) {
    remember(document as unknown as HistoryDocument);
  });

  schema.pre('validate', function () {
    const document = this as unknown as HistoryDocument;
    const history = document.history;
    if (!Array.isArray(history) || history.length === 0) {
      document.invalidate('history', 'Custody policy history must be nonempty');
      return;
    }
    if (history.length > MAX_CUSTODY_POLICY_HISTORY_ENTRIES) {
      document.invalidate('history', `Custody policy history capacity is ${MAX_CUSTODY_POLICY_HISTORY_ENTRIES}; history cannot be truncated`);
      return;
    }
    for (const [index, entry] of history.entries()) {
      if (entry.revision !== index + 1 || !(entry.at instanceof Date) || !Number.isFinite(entry.at.getTime()) || (index > 0 && entry.at < history[index - 1].at)) {
        document.invalidate('history', 'Custody policy history event revisions must be contiguous and chronological');
        return;
      }
    }

    if (document.isNew) return;

    const original = document.$locals.custodyPolicyHistorySnapshot as HistorySnapshot | null | undefined;
    if (!original) {
      document.invalidate('history', 'Persisted custody policy history must be selected before lifecycle changes');
      return;
    }
    if (history.length >= MAX_CUSTODY_POLICY_HISTORY_ENTRIES && history.length !== JSON.parse(original.entries).length) {
      document.invalidate('history', `Custody policy history capacity is ${MAX_CUSTODY_POLICY_HISTORY_ENTRIES}; history cannot be truncated`);
      return;
    }

    const currentPrefix = serializeHistory(history.slice(0, JSON.parse(original.entries).length));
    if (currentPrefix !== original.entries || history.length !== JSON.parse(original.entries).length + 1) {
      document.invalidate('history', 'Custody policy history is append-only; exactly one event must be appended');
      return;
    }
    const expectedRevision = original.businessRevision + (advancesBusinessRevision ? 1 : 0);
    if (document.revision !== expectedRevision) {
      document.invalidate('revision', advancesBusinessRevision
        ? 'Verifier grant business revision must advance exactly once per lifecycle event'
        : 'Policy revision is immutable; publish a new policy revision instead');
    }
  });
}

const unsupportedMutation = function (): never {
  throw new Error('Custody policy and verifier grant query mutations require a typed authorized service');
};

const queryMutationMethods = [
  'update', 'updateOne', 'updateMany', 'replaceOne', 'findOneAndUpdate',
  'findOneAndReplace', 'findOneAndDelete', 'findOneAndRemove',
  'findByIdAndUpdate', 'findByIdAndDelete', 'findByIdAndRemove',
  'deleteOne', 'deleteMany', 'remove',
] as const;

export function installCustodyPolicyMutationGuards(schema: Schema) {
  const mutableSchema = schema as unknown as {
    query: Record<string, (...args: unknown[]) => never>;
    methods: Record<string, (...args: unknown[]) => never>;
    statics: Record<string, (...args: unknown[]) => never>;
  };
  for (const operation of queryMutationMethods) {
    mutableSchema.query[operation] = unsupportedMutation;
    mutableSchema.statics[operation] = unsupportedMutation;
  }
  for (const operation of ['deleteOne', 'updateOne', 'replaceOne'] as const) {
    mutableSchema.methods[operation] = unsupportedMutation;
  }
  for (const operation of ['insertMany', 'bulkWrite', 'bulkSave'] as const) {
    mutableSchema.statics[operation] = unsupportedMutation;
  }
  mutableSchema.statics.aggregate = unsupportedMutation;
  schema.pre('insertMany', unsupportedMutation);
  schema.pre('bulkWrite', unsupportedMutation);
  schema.pre('updateOne', { query: true, document: false }, unsupportedMutation);
  schema.pre('updateMany', { query: true, document: false }, unsupportedMutation);
  schema.pre('replaceOne', { query: true, document: false }, unsupportedMutation);
  schema.pre('findOneAndUpdate', { query: true, document: false }, unsupportedMutation);
  schema.pre('findOneAndReplace', { query: true, document: false }, unsupportedMutation);
  schema.pre('deleteOne', { query: true, document: false }, unsupportedMutation);
  schema.pre('deleteMany', { query: true, document: false }, unsupportedMutation);
}

/** Blocks direct Mongoose NativeCollection mutation calls while allowing the
 * validated document save currently executing for this exact model. */
export function installCustodyPolicyCollectionGuards(Model: {
  modelName: string;
  prototype: object;
  collection: object;
}) {
  const modelName = Model.modelName;
  const prototype = Model.prototype as Record<string, unknown>;
  const collection = Model.collection as Record<string, unknown>;
  for (const method of ['save', '$save'] as const) {
    const originalSave = prototype[method];
    if (typeof originalSave !== 'function') throw new Error(`Mongoose document ${method} method is unavailable`);
    Object.defineProperty(prototype, method, {
      configurable: true,
      value: function (this: Document, ...args: unknown[]) {
        return documentSaveContext.run(modelName, () => Reflect.apply(originalSave, this, args));
      },
    });
  }

  const mutationMethods = [
    'insertOne', 'insertMany', 'update', 'updateOne', 'updateMany', 'replaceOne',
    'findOneAndUpdate', 'findOneAndReplace', 'deleteOne', 'deleteMany',
    'findOneAndDelete', 'findOneAndRemove', 'remove', 'bulkWrite',
  ] as const;
  for (const method of mutationMethods) {
    const original = collection[method];
    if (typeof original !== 'function') continue;
    Object.defineProperty(collection, method, {
      configurable: true,
      value: function (this: object, ...args: unknown[]) {
        if (documentSaveContext.getStore() !== modelName) {
          throw new Error(`Custody policy collection writes require a validated ${modelName} document save`);
        }
        return Reflect.apply(original, this, args);
      },
    });
  }
}
