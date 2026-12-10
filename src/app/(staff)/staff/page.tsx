"use client";

import { useStaff } from "@/lib/staff-context";
import { PeoplePanel } from "@/components/admin/PeoplePanel";
import type { Biz } from "@/lib/admin";

/**
 * The owner's own team page. Same tools as the Control Center: roles from the
 * templates, a temporary password (mobile or email) or an invite link, own ticks,
 * password reset, turn off, remove. The server stops an owner from adding or
 * changing another owner.
 */
export default function StaffPage() {
  const { restaurant, isOwner } = useStaff();

  if (!isOwner) return <p className="p-6 text-muted">Only the owner can manage staff.</p>;

  const biz = {
    id: restaurant.id,
    name: restaurant.name,
    business_type: restaurant.business_type,
    max_staff: restaurant.max_staff,
  } as unknown as Biz;

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4 max-w-3xl w-full mx-auto">
      <div>
        <h1 className="font-display">Staff</h1>
        <p className="text-sm text-muted mt-1">
          Add people with a mobile number and a temporary password, or send an email invite. Pick a role; change one person&apos;s ticks if they need something different. Money actions are checked on the server too.
        </p>
      </div>
      <PeoplePanel biz={biz} ownerMode />
    </div>
  );
}
