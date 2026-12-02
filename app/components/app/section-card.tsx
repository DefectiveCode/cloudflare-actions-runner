import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';

export function SectionCard({ title, children }: { title: string; children: ReactNode }): ReactNode {
    return (
        <Card className="gap-4 py-5">
            <CardHeader className="px-4 sm:px-5">
                <CardTitle className="section-title">
                    <h2>{title}</h2>
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 px-4 sm:px-5">{children}</CardContent>
        </Card>
    );
}
