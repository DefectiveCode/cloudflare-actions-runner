import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';

export function SectionCard({ title, children }: { title: string; children: ReactNode }): ReactNode {
    return (
        <Card>
            <CardHeader>
                <CardTitle className="section-title">
                    <h2>{title}</h2>
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">{children}</CardContent>
        </Card>
    );
}
