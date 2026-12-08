import { z } from 'zod';
import { base, ok } from '../http/index.ts';
import { coreTranslator, resolveUserLocale } from '../i18n/index.ts';
import {
    coreAreas,
    entitledCoreApps,
    navigationGroupSchema,
    satusehatArea,
    visibleNavigation,
} from './navigation.ts';
import { Workspace } from './workspace.ts';

const organization = (item: {
    id: string;
    name: string;
    classification: 'legal_entity' | 'operating_unit';
}) => ({ id: item.id, name: item.name, classification: item.classification });

// Data bersama Shell, pengganti shared props HandleInertiaRequests CoreERP: pengguna, workspace aktif beserta
// pilihannya, dan menu yang sudah disaring izin. Nama field mengikuti CoreERP supaya komponen Shell pindah apa adanya.
export function shellRoutes() {
    return {
        shell: base
            .route({
                method: 'GET',
                path: '/api/v1/shell',
                outputStructure: 'detailed',
            })
            .handler(async ({ context }) => {
                // Satu aplikasi per module di katalog, dengan nama dari baris apps dan kelompok dari apps.navigation yang ditulis
                // migration module-nya, jadi Core tidak menulis nama atau label module mana pun.
                const moduleAreas = (
                    await context.db.rows(
                        z.object({
                            id: z.string(),
                            name: z.string(),
                            icon: z.string().nullable(),
                            navigation: z.unknown(),
                        }),
                        "select id, name, icon, navigation from apps where id <> 'core' and navigation is not null order by id",
                    )
                ).map((row) => ({
                    id: row.id,
                    label: row.name,
                    icon: row.icon,
                    groups:
                        z.array(navigationGroupSchema).safeParse(row.navigation)
                            .data ?? [],
                }));
                const shell = await Workspace.shell(
                    context.db,
                    context.session,
                    moduleAreas.flatMap((area) =>
                        area.groups.flatMap((group) =>
                            group.items.flatMap((item) =>
                                item.permission ? [item.permission] : [],
                            ),
                        ),
                    ),
                );
                // Module hanya tampil di katalog bila tenant aktif berhak memakainya dan module itu sudah terpasang
                // (core_module_installations). Entitlement saja tidak cukup: migration module belum tentu berjalan.
                const usable = new Set(
                    shell.membership
                        ? (
                              await context.db.rows(
                                  z.object({ module_id: z.string() }),
                                  `select i.module_id from core_module_installations i
                                   where i.tenant_id = $1 and i.status = 'installed'
                                     and exists (select 1 from tenant_app_entitlements e
                                                 where e.tenant_id = i.tenant_id and e.app_id = i.module_id and e.status = 'active'
                                                   and (e.ends_at is null or e.ends_at > current_timestamp))`,
                                  [shell.membership.tenant_id],
                              )
                          ).map((row) => row.module_id)
                        : [],
                );
                // Module yang sudah dibeli tenant tetapi belum terpasang tampil nonaktif di katalog, seperti CoreERP,
                // supaya orang tahu ia ada tetapi belum bisa dibuka. Tidak disaring izin: duty module baru ada setelah
                // ia terpasang. Module yang tidak dibeli tidak tampil sama sekali.
                const uninstalledApps = shell.membership
                    ? await context.db.rows(
                          z.object({
                              id: z.string(),
                              label: z.string(),
                              icon: z.string().nullable(),
                          }),
                          `select a.id, a.name as label, a.icon from apps a
                               where a.id <> 'core'
                                 and exists (select 1 from tenant_app_entitlements e
                                             where e.tenant_id = $1 and e.app_id = a.id and e.status = 'active'
                                               and (e.ends_at is null or e.ends_at > current_timestamp))
                                 and not exists (select 1 from core_module_installations i
                                                 where i.tenant_id = $1 and i.module_id = a.id and i.status = 'installed')
                               order by a.id`,
                          [shell.membership.tenant_id],
                      )
                    : [];
                const locale = await resolveUserLocale(context.db, {
                    userLanguage: shell.user.language,
                    preferenceLanguage: shell.user.preferences.language,
                    preferenceFormatRegion:
                        shell.user.preferences.format_region,
                    legalEntityId: shell.legalEntity?.id ?? null,
                });
                const t = coreTranslator(locale.language);
                const navigation = visibleNavigation(
                    [
                        ...coreAreas.filter(
                            (area) =>
                                area !== satusehatArea ||
                                usable.has('healthcare'),
                        ),
                        ...entitledCoreApps
                            .map((app) => app.area)
                            .filter((area) => usable.has(area.id)),
                        ...moduleAreas.filter((area) => usable.has(area.id)),
                    ],
                    shell.permissions,
                ).map((area) => ({
                    ...area,
                    label: t(area.label),
                    groups: area.groups.map((group) => ({
                        ...group,
                        label: t(group.label),
                        items: group.items.map((item) => ({
                            ...item,
                            label: t(item.label),
                            section: item.section ? t(item.section) : null,
                        })),
                    })),
                }));
                return ok({
                    auth: {
                        user: {
                            id: shell.user.id,
                            name: shell.user.name,
                            email: shell.user.email,
                            preferences: shell.user.preferences,
                        },
                        membership: shell.membership,
                    },
                    locale,
                    workspace: {
                        memberships: shell.memberships,
                        active_legal_entity: shell.legalEntity
                            ? organization(shell.legalEntity)
                            : null,
                        active_org_unit: shell.orgUnit
                            ? organization(shell.orgUnit)
                            : null,
                        legal_entities: shell.legalEntities.map(organization),
                        org_units: shell.orgUnits.map(organization),
                    },
                    navigation,
                    uninstalled_apps: uninstalledApps.map((app) => ({
                        ...app,
                        label: t(app.label),
                    })),
                    environment: context.session.environment
                        ? {
                              kind: context.session.environment.kind,
                              name: context.session.environment.name,
                          }
                        : null,
                });
            }),
    };
}
