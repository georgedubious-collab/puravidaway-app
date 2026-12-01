import type { Metadata, ResolvingMetadata } from "next";
import { DRIVE_WITH_US_PATH, DriveWithUsPage, driveWithUsMeta } from "@/components/site/pages/DriveWithUsPage";
import { bilingualMetadata } from "@/lib/pageMeta";

export async function generateMetadata(_props: unknown, parent: ResolvingMetadata): Promise<Metadata> {
  return bilingualMetadata(parent, { enPath: DRIVE_WITH_US_PATH, lang: "es", ...driveWithUsMeta("es") });
}

export default async function Page() {
  return <DriveWithUsPage lang="es" />;
}
