import { z } from 'zod';

import { phoneSchema } from '@/components/ui/phone-schema';
import { USER_FEDERATIONS } from '@/types/users';

/** Schéma du formulaire utilisateur : le mot de passe n'est demandé qu'à la création. */
export const createUserFormSchema = (isCreating: boolean) =>
  z
    .object({
      email: z.email('Email invalide'),
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      phone: phoneSchema,
      organisation: z.string().optional(),
      roles: z.string().min(1, 'Au moins un rôle est requis'),
      federations: z.array(z.enum(USER_FEDERATIONS)),
      password: isCreating
        ? z.string().min(8, 'Le mot de passe doit contenir au moins 8 caractères')
        : z.string().optional(),
      confirmPassword: isCreating ? z.string() : z.string().optional(),
    })
    .refine(
      data => {
        if (isCreating) {
          return data.password === data.confirmPassword;
        }
        return true;
      },
      {
        message: 'Les mots de passe ne correspondent pas',
        path: ['confirmPassword'],
      },
    );
