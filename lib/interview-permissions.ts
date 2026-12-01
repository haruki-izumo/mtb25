/** Only the member who added the interview, or an admin (CEO), may edit it. */
export function canEditProcess(
  user: { id: string; role: string },
  ownerMemberId: string,
): boolean {
  return user.role === "ADMIN" || user.id === ownerMemberId;
}
