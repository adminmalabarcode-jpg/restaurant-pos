import { redirect } from "next/navigation";

/** Rights now come from the role templates (Control Center) and the Staff page. */
export default function ClinicRightsMoved() {
  redirect("/staff");
}
