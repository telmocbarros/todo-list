/**
 * Work that a change committed to doing: written in the same transaction as the change, and removed
 * in the same transaction as the work, so it happens exactly once even across restarts.
 */
export interface OutboxMessageModel {
  id: string;
  userId: string;
  /** The only kind so far: a deleted label must still be detached from the todos that had it. */
  type: 'label.deleted';
  payload: { labelId: string };
  /** When the change happened; what the work records is dated with it. */
  createdAt: string;
}
