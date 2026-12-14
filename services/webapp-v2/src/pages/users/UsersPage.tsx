import { ArrowLeft, Monitor, Plus, Smartphone, type LucideIcon } from 'lucide-react';
import { useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import Layout from '@/components/layout/Layout';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { RaceTabsList, RaceTabsTrigger } from '@/components/ui/race-tabs';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import type { UserSource } from '@/types/users';
import { useUserManagement } from '@/utils/user-management';

import { UsersTabPanel } from './UsersTabPanel';

const TABS: { value: UserSource; label: string; icon: LucideIcon }[] = [
  { value: 'opendossard', label: 'Utilisateurs Open Dossard', icon: Monitor },
  { value: 'dossardeur', label: 'Utilisateurs Dossardeur', icon: Smartphone },
];

export default function UsersPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // Un délégué ne gère que des comptes Open Dossard : pas d'onglet Dossardeur.
  const { isDelegate } = useUserManagement();
  const tabs = isDelegate ? TABS.filter(tab => tab.value === 'opendossard') : TABS;

  // Défaut = Open Dossard : c'est la population administrable (ajout/édition),
  // et les anciens liens/bookmarks vers /users (avant les onglets) visaient
  // cette liste-là
  const activeTab: UserSource =
    !isDelegate && searchParams.get('tab') === 'dossardeur' ? 'dossardeur' : 'opendossard';

  // Changer d'onglet repart d'un état vierge (recherche, tri, pagination) :
  // chaque onglet interroge une population différente, conserver l'offset ou
  // le terme de recherche de l'autre onglet n'aurait pas de sens
  const handleTabChange = useCallback(
    (tab: string) => {
      setSearchParams({ tab }, { replace: true });
    },
    [setSearchParams]
  );

  const toolbarLeft = (
    <Button variant="outline" onClick={() => navigate(-1)}>
      <ArrowLeft className="h-4 w-4" /> Retour
    </Button>
  );

  // L'ajout d'utilisateur n'existe que côté Open Dossard : les comptes
  // Dossardeur sont créés par l'app mobile (Firebase Auth)
  const toolbar =
    activeTab === 'opendossard' ? (
      <Button onClick={() => navigate('/user/new')}>
        <Plus className="h-4 w-4 mr-2" />
        Ajouter un utilisateur
      </Button>
    ) : undefined;

  return (
    <Layout title="Utilisateurs" toolbar={toolbar} toolbarLeft={toolbarLeft}>
      {/* Chaîne flex-1/min-h-0 jusqu'au DataTable (fillHeight) : le tableau
          scrolle en interne et la pagination reste visible sans scroll de page */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full gap-0 flex-1 min-h-0">
        <RaceTabsList>
          {tabs.map(tab => (
            <RaceTabsTrigger key={tab.value} value={tab.value}>
              <tab.icon className="h-6 w-6" strokeWidth={2.5} />
              <span className="text-base font-bold">{tab.label}</span>
            </RaceTabsTrigger>
          ))}
        </RaceTabsList>
        {tabs.map(tab => (
          <TabsContent key={tab.value} value={tab.value} className="mt-0 min-h-0 flex flex-col">
            <Card className="rounded-t-none border-t-0 flex-1 min-h-0">
              <CardContent className="pt-6 flex-1 min-h-0 flex flex-col">
                <UsersTabPanel source={tab.value} />
              </CardContent>
            </Card>
          </TabsContent>
        ))}
      </Tabs>
    </Layout>
  );
}
