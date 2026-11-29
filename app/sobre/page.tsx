import { AboutSection } from "@/components/home/about-section";

export default function SobrePage() {
    return (
        <main className="px-6 py-12 md:px-10 md:py-16">
            <div className="mx-auto max-w-5xl">
                <div className="grid gap-10 md:grid-cols-12">
                    <div className="md:col-span-8 md:col-start-5">
                        <AboutSection
                            leadClassName="text-2xl leading-tight md:text-4xl md:leading-tight"
                            bodyClassName="mt-12 max-w-2xl space-y-6 text-base leading-relaxed md:text-lg"
                        />
                    </div>
                </div>
            </div>
        </main>
    );
}