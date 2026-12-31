# Сверка экранов и компонентов mda с Figma

Дата аудита: 31 декабря 2026 года  
Источник Figma: файл `3CmMv8wYlyNz9qDDdOd2Ka` (страницы `screens` `27:2`, `components` `1911:10599`, `android` `879:4062`, `logos` `56:2`)  
Каталог компонентов: `MDA / Локальные компоненты` (`1913:7339`: секции `538:933`, `1913:7349`–`1913:7380`)

---

## 1. Методология

- Данные макетов получены напрямую через официальный Figma MCP (`get_metadata`, `get_design_context`, `get_variable_defs`, `get_screenshot`).
- `get_metadata` не отдаёт бейджи `Ready for Development`, поэтому проверены актуальные узлы из `components`, `screens` (`mda desktop` `552:1808`, `mda mobile` `700:4535`, `for abooks` `1309:12604`) и `android/notifications` (`1669:19872`).
- Выполнена визуальная проверка реального рендера в Chromium на целевых viewport `1440×900` (desktop) и `360×800` (mobile) через `/component-preview` до и после правок.
- Формат длительности проверяется по [frontend-decisions.md](frontend-decisions.md) (`HH:MM` / `HH:MM / HH:MM`), а не по черновой подписи `54m` в макетах Figma.

---

## 2. Итоговые статусы после правок

| Компонент / экран | Узел Figma | Статус | Комментарий |
|---|---|---|---|
| **Logo** | `317:1293` | **PASS** | `56×56` (`size-14`, круг `40×40`), SVG-контуры без внешней шрифтовой зависимости. |
| **TopNav** | `372:643` / `573:2529` | **PASS** | Внутренний wrapper `max-w-[1200px]`, иконка `+ Add` `16px` (`size-4`). |
| **AppShell (прод-экраны)** | `374:295` | **PASS** | Экраны передают `pageHeaderVisible={false}` и рендерят `PageHeader` внутри карточки `bg-card`. |
| **BottomNav** | `1269:7839` (`new`) | **PASS** | 5 пунктов (`Player`, `Podcasts`, `Abooks`, `Settings`, `Add`), высота `65px`, иконки `28px`. |
| **AuthShell / AuthCard** | `343:348` / `328:533` | **PASS** | Вертикальное центрирование `lg:items-center`, карточка `430px`, `rounded-[10px]`, `px-6 py-7`. |
| **AddPodcast / FileDropzone** | `521:540` / `517:504` | **PASS** | В режиме OPML отображается кнопка `"Import file"`. |
| **Player (Desktop & Mobile)** | `462:2515` / `542:1347` / `686:2505` | **PASS** | На desktop и mobile кнопка Play/Pause `56×56px`, иконка `21×22px` (`player-play.svg`) / `22px` (`PauseIcon`). Отличие `Show notes` у подкастов вместо `Show chapters` — согласовано. |
| **MiniPlayer** | `1843:13291` | **PASS** | `200×52px`, `rounded-2xl`, отступ снизу `54px` на desktop. |
| **PlaylistQueue / EpisodeRow** | `472:520` / `542:1347` / `686:2505` | **PASS** | Очередь плеера использует `actionSize="lg"` (`44×44` кнопки, `24px` иконки); исправлено центрирование заголовка в `layout="auto"` (`md:self-start`); на mobile длительность и дата разнесены через `justify-between`. |
| **Podcasts Desktop** | `546:2209` | **PASS** | Иконки в `Refresh all` / `Show all` `16px` (`size-4`) на desktop и `24px` (`size-6`) на mobile; кнопки строк выпусков `36×36` с иконками `24px`. |
| **PodcastCard** | `526:597` (`418:865` / `526:598`) | **PASS** | Selected: `border-transparent bg-accent` без рамки; иконка `Refresh` `16px` (`size-4`). Ширина на desktop оставлена единой `285px` (`basis-[285px]`) чтобы карусель не прыгала при выборе. |
| **Podcasts Mobile** | `1742:7080` | **PASS** | Карточка по `526:597`, длительность и дата разнесены по краям (`justify-between`), `pl-3` без drag handle. |
| **Audiobooks Desktop** | `1272:8113` | **PASS** | Структура, иконки и строки `70px` совпадают. |
| **Settings** | `545:1766` / `1742:7311` | **PASS** | Сетка `1 → 2 (md) → 3 (≥1360px)`. Отсутствие подзаголовка в шапке и наличие `Use mini player` — согласовано. |
| **NotificationBanner** | `1908:10584` (`1669:19872`) | **PASS** | Структура, рамки, кнопки `44×44` совпадают. Текст кнопки оставлен `Retry` (в макете `Try again`). |
| **ShowNotes / AbookChapter** | `544:1104` / `1309:11657` | **OPEN** | `show-notes.tsx` использует нативный браузерный скроллбар вместо статического `6px` оверлея в Figma. |
| **Шрифты** | — | **PASS** | Подключены локальные `@fontsource-variable/inter` (`Inter Variable`) и `@fontsource-variable/nunito` (`Nunito Variable` для подписей `-15` / `+30` / speed). |

---

## 3. Что изменено в коде (31 декабря 2026)

- [player.tsx](file:///Users/cross/Desktop/VirtualBuddyShared/mda/frontend/src/components/mda/player.tsx): мобильная кнопка Play/Pause приведена к `56×56px` с иконкой `21×22px` (`player-play.svg`) / `22px` (`PauseIcon`), убран мёртвый `TransportButton` (`md:size-12`); подписи `-15` / `+30` / speed переведены на `--font-caption` (`Nunito Variable`).
- [mini-player.tsx](file:///Users/cross/Desktop/VirtualBuddyShared/mda/frontend/src/components/mda/mini-player.tsx): подписи `-15` / `+30` переведены на `--font-caption`.
- [episode-row.tsx](file:///Users/cross/Desktop/VirtualBuddyShared/mda/frontend/src/components/mda/episode-row.tsx) и [home-screen.tsx](file:///Users/cross/Desktop/VirtualBuddyShared/mda/frontend/src/screens/home-screen.tsx): добавлен `actionSize?: "default" | "lg"` (`lg` = `44×44` для очереди плеера, `default` = `36×36` с иконками `24px` для `Podcasts`); исправлен баг `self-center` → `md:self-start` в `layout="auto"`; на mobile добавлен `justify-between` для длительности и даты.
- [podcast-card.tsx](file:///Users/cross/Desktop/VirtualBuddyShared/mda/frontend/src/components/mda/podcast-card.tsx): состояние `selected` приведено к `526:598` (`border-transparent bg-accent`, без рамки); иконка `Refresh` увеличена до `size-4` (`16px`).
- [top-nav.tsx](file:///Users/cross/Desktop/VirtualBuddyShared/mda/frontend/src/components/mda/top-nav.tsx): внутренний контейнер ограничен `max-w-[1200px]`, иконка `+ Add` уменьшена до `size-4` (`16px`).
- [subscriptions-screen.tsx](file:///Users/cross/Desktop/VirtualBuddyShared/mda/frontend/src/screens/subscriptions-screen.tsx): иконки `Refresh all` и `Show all` переведены на `isMobile ? "size-6" : "size-4"`.
- [screen-utils.ts](file:///Users/cross/Desktop/VirtualBuddyShared/mda/frontend/src/screens/screen-utils.ts): `formatEpisodeDuration` и `formatPlaybackProgressDuration` переведены на `formatDurationHHMM` (`HH:MM` / `HH:MM / HH:MM`) согласно [frontend-decisions.md](frontend-decisions.md).
- [settings-screen.tsx](file:///Users/cross/Desktop/VirtualBuddyShared/mda/frontend/src/screens/settings-screen.tsx): добавлен промежуточный брейкпоинт `md:grid-cols-2`.
- [index.css](file:///Users/cross/Desktop/VirtualBuddyShared/mda/frontend/src/index.css) и [package.json](file:///Users/cross/Desktop/VirtualBuddyShared/mda/frontend/package.json): подключены локальные `@fontsource-variable/inter` и `@fontsource-variable/nunito`.
- [component-preview.tsx](file:///Users/cross/Desktop/VirtualBuddyShared/mda/frontend/src/screens/component-preview.tsx): `desktop-subscriptions` приведён к прод-экрану (`PageHeader` внутри карточки, правильные варианты кнопок), `desktop-player`/`mobile-player` обновлены под `actionSize="lg"`, `notesDisabled={false}` и `HH:MM`.
- Удалены неиспользуемые `frontend/src/components/Banner.tsx` и `frontend/src/components/Banner.css`.

---

## 4. Открытые вопросы и расхождения в Figma / доках

1. **Контрастность токенов** (унаследована из Figma):
   - Dark `--primary` (`#1e529a`) на `--background` (`#1c1f24`): **2.15:1** (< 3:1 для UI/иконок).
   - Dark `--primary` (`#1e529a`) на `--card` (`#25292c`, например `Mark all listened`): **1.91:1** (< 4.5:1 для текста).
   - Light `--primary-foreground` (`#f7fee7`) на `--primary` (`#5ea500`): **2.96:1** (< 4.5:1 для текста).
   - Dark `--destructive` (`#f83d41`) на `--card` (`#25292c`): **4.00:1** (< 4.5:1 для мелкого текста).
2. **`ShowNotes` (`544:1104`):** решение по кастомному `6px` скроллбару вместо нативного.
3. **Устаревшие элементы внутри Figma:** `Home Screen Mobile` (`686:2505`) подсвечивает активными сразу `Player` и `Podcasts`; `Settings Screen Mobile` (`1742:7311`) без `Use mini player` и со старым 4-табовым `BottomNav`; `Subscriptions` (`546:2209`) со старой 4-й кнопкой Download; `mini-player` (`1843:13291`) и `notifications` (`1908:10584`) с зелёным fallback `#077b50` вместо `#1e529a`.
