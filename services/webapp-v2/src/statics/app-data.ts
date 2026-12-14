import {
  Building2,
  Calendar,
  CircleHelp,
  CreditCard,
  Home,
  IdCard,
  LayoutDashboard,
  ListOrdered,
  Trophy,
  User2,
} from 'lucide-react';

import { canManageUsers } from '@/utils/user-management';

export const appData = {
  user: {
    firstName: 'John',
    lastName: 'Doe',
    email: 'john.doe@dossardeur.com',
    avatar: '/avatars/shadcn.jpg',
  },
  app: {
    name: 'Open Dossard',
    logoUrl: '/logood.png',
    version: __APP_VERSION__,
  },
  pages: [
    {
      name: 'Accueil',
      url: '/',
      icon: Home,
    },
    {
      name: 'Licences',
      url: '/licences',
      icon: IdCard,
    },
    {
      name: 'Clubs',
      url: '/clubs',
      icon: Building2,
    },
    {
      name: 'Épreuves',
      url: '/competitions',
      icon: Calendar,
    },
    {
      name: 'Challenges',
      url: '/challenges',
      icon: Trophy,
    },
    {
      name: 'Palmarès',
      url: '/palmares',
      icon: ListOrdered,
    },
    {
      name: 'Statistiques',
      url: '/dashboard',
      icon: LayoutDashboard,
    },
    {
      name: 'Paiements',
      url: '/payments',
      icon: CreditCard,
      requiredRoles: ['SUPER_ADMIN'],
    },
    {
      // Guide de l'organisateur, publié sur le site public : ouvert dans un nouvel onglet.
      name: 'Aide',
      url: 'https://www.opendossard.com/guide/',
      icon: CircleHelp,
      external: true,
    },
    {
      name: 'Utilisateurs',
      url: '/users',
      icon: User2,
      // Super admin, ou délégué sur son périmètre.
      visibleTo: canManageUsers,
      // Réservé à quelques profils : placé en dernier, isolé par un séparateur.
      separated: true,
    },
  ],
};
