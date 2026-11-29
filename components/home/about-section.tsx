type AboutSectionProps = {
    leadClassName: string;
    bodyClassName: string;
};

export function AboutSection({ leadClassName, bodyClassName }: AboutSectionProps) {
    return (
        <>
            <p className={leadClassName}>
                A Casa Elefante é mais que uma loja de discos.
                Somos um ponto de encontro para amantes da música
                independente, um espaço para descobrir novos sons e
                reviver clássicos.
            </p>

            <div className={bodyClassName}>
                <p>
                    Nascemos em São Paulo com a missão de fortalecer
                    a cena da música independente, oferecendo uma
                    curadoria especial de livros, discos de vinil,
                    CDs e K7s.
                </p>

                <p>
                    Acreditamos no poder da cultura e da música para
                    conectar pessoas e criar experiências
                    memoráveis.
                </p>
            </div>
        </>
    );
}
