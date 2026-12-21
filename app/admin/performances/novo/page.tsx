
import Link from "next/link";

import {
    PerformanceForm,
} from "@/components/admin/performances/performance-form";

export default function NewPerformancePage() {
    return (
        <main className="min-h-screen bg-[#D2232A] p-6 text-[#FFFFFF] md:p-10">
            <div className="mx-auto flex max-w-3xl flex-col gap-8">
                <div className="flex flex-col gap-6">
                    <div>
                        <Link
                            href="/admin/performances"
                            className="inline-flex w-fit items-center justify-center rounded-xl border border-black bg-[#FFFFFF] px-6 py-3 text-sm font-medium text-black shadow-[-5px_5px_0_0_#000] transition-all duration-200 hover:-translate-y-1 hover:shadow-[-5px_9px_0_0_#000]"
                        >
                            ← Toda Terça Tem
                        </Link>
                    </div>

                    <div>
                        <h1 className="font-october text-5xl uppercase leading-none text-[#FFFFFF] md:text-6xl">
                            Nova apresentação
                        </h1>

                        <p className="mt-3 text-sm text-[#FFFFFF]/80 md:text-base">
                            Adicione uma nova apresentação do Toda Terça Tem.
                        </p>
                    </div>
                </div>

                <div className="border-t border-[#FFFFFF]/30" />

                <PerformanceForm />
            </div>
        </main>
    );
}
