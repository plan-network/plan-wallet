import { DirectSecp256k1HdWallet, Registry } from '@cosmjs/proto-signing';
import { SigningStargateClient, GasPrice, defaultRegistryTypes } from '@cosmjs/stargate';
import { BinaryWriter } from 'cosmjs-types/binary';
import { MsgVote } from 'cosmjs-types/cosmos/gov/v1/tx';
import QRCode from 'qrcode';

let CHAIN_ID = 'plancoin-2-test-1';
const PREFIX = 'plan';
const DENOM = 'uplan';
const DECIMALS = 1_000_000;
const VAULT_STORAGE_KEY = 'plancoin_2_plan_vault_v2';
const SESSION_MNEMONIC_KEY = 'plancoin_2_quick_session_v3';
const SESSION_MODE_KEY = 'plancoin_2_session_mode_v2';
const REINVEST_TS_PREFIX = 'plancoin_2_tier1_reinvest_ts_';
const TIER1_REINVEST_COOLDOWN_MS = 12 * 3600 * 1000; // 12 hours manual-only reinvest cooldown for Tier-1 wallets
const STAKE_GAS_RESERVE_UPLAN = 50000; // 0.05 PLAN kept liquid for ~10-12 reward claims/reinvests

const BECH32_PLAN_RE = /^plan1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/;
const BECH32_OSMO_RE = /^osmo1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/;

// --- Minimal Pure Protobuf Wire Encoder for Custom PlanCoin 2.0 Claim Module ---
function makeProtoType(encodeFn) {
  return {
    encode(message, writer = BinaryWriter.create()) {
      encodeFn(message, writer);
      return writer;
    },
    decode() { return {}; },
    fromPartial(obj) { return obj; },
  };
}

const MsgClaimUnlockedType = makeProtoType((m, w) => {
  if (m.claimer) w.uint32(10).string(m.claimer);
});

function createPlanRegistry() {
  const reg = new Registry(defaultRegistryTypes);
  reg.register('/plan.claim.v1.MsgClaimUnlocked', MsgClaimUnlockedType);
  reg.register('/cosmos.gov.v1.MsgVote', MsgVote);
  return reg;
}

function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const I18N = {
  ru: {
    navWallet: 'Кошелёк',
    navClaim: 'Возврат 2022',
    navGov: 'Голосование',
    navBridge: 'Биржа Osmosis',
    navExplorer: 'Эксплорер',
    connectWallet: 'Подключить',
    btnHelp: 'Справка',
    tipHelpBtn: 'Открыть подробный гид: что за кошелёк, как войти, что тестировать и FAQ.',
    tipNetPill: 'Активная тестовая сеть PlanCoin 2.0. Новый блок выпускается ровно каждые 5 секунд.',
    tipNavWallet: 'Главный экран: баланс PLAN, бесплатный кран +100, переводы, делегирование и история операций.',
    tipNavClaim: 'Паспорт держателей 2022 года: фонд 4 000 000 PLAN в делегировании и график выдачи 1:1.',
    tipNavGov: 'Ончейн-голосование сети (x/gov): параметры и плавное снижение эмиссии вплоть до 0%.',
    tipNavBridge: 'Межсетевой мост IBC для прямого обмена PLAN / USDC на децентрализованной бирже Osmosis.',
    tipNavExplorer: 'Живая лента блоков (5 сек) и список работающих серверов-валидаторов.',
    tipConnectBtn: 'Войти через Keplr, создать личный кошелёк в 1 клик или восстановить по 24 словам.',
    tipCopyAddr: 'Скопировать ваш личный адрес plan1... чтобы отправить его в чат или получить перевод.',
    tipSendBtn: 'Перейти к форме мгновенной отправки монет PLAN другому участнику (блок 5 сек).',
    tipReceiveBtn: 'Показать крупный QR-код и полный адрес для удобного получения перевода с телефона.',
    tipFaucetBtn: 'Бесплатно начислить 100 тестовых PLAN на ваш адрес (доступно раз в 20 сек).',
    tipTier1Card: 'Базовое PoS-делегирование в тестовой сети от 1 PLAN. Ключи остаются у вас, 100% совместимо с Keplr.',
    tipAutoMine: 'После получения монет из крана автоматически предложит отправить часть в делегирование.',
    tipStartMining: 'Открыть окно делегирования: делегировать монеты валидатору или поставить на вывод (21 день).',
    tipReinvest: 'Ручной реинвест (раз в 12 ч): одной транзакцией собирает награды и добавляет в стейк. В обычном кошельке только вручную — без авто-ботов.',
    tipClaimRewards: 'Вывести накопленные награды делегирования на ваш свободный баланс без остановки стейкинга.',
    tipMemoField: 'Необязательная текстовая подпись к переводу (например, «тест от Ивана»). Видна всем в сети.',
    tipFeeField: 'Минимальная оплата валидаторам за запись транзакции (защита от спама). Оставляйте немного PLAN.',
    tipClaimStaked: 'Монеты Фонда Возврата не лежат мёртвым грузом — они делегированы и майнят в Резерв.',
    tipClaimBuffer: 'Свободный остаток в Фонде, готовый к мгновенной выплате размороженных долей 2022 года.',
    tipClaimNow: 'Забрать уже размороженную часть вашего исторического баланса 2022 (если адрес в реестре).',
    tipGovVote: 'Подписать и записать ваш голос (ЗА / ПРОТИВ / ВОЗДЕРЖАЛСЯ / ВЕТО) в блокчейн.',
    tipIbcChannel: 'Номер открытого IBC-канала между сетью PlanCoin 2.0 и Osmosis (активируется после mainnet).',
    tipOsmoAddr: 'Ваш личный адрес в сети Osmosis, начинающийся с osmo1...',
    tipIbcSend: 'Отправить PLAN через IBC на биржу Osmosis с защитой авто-возврата при таймауте 15 мин.',
    tipQuickWallet: 'Создаёт уникальный личный кошелёк из 24 слов прямо в браузере (идеально для теста с телефона).',
    tipPinVault: 'Зашифрует ваши 24 слова прямо в браузере алгоритмом AES-GCM (требуется HTTPS). На сервер не уходит.',
    tipUnbond21d: 'Стандарт Cosmos PoS: после запроса на вывод монеты размораживаются 21 день и возвращаются на баланс.',
    helpTitle: 'Справка по кошельку PlanCoin 2.0 (PLAN)',
    helpS1Title: '1. Что это за кошелёк?',
    helpS1Text: 'Это официальный некастодиальный веб-кошелёк тестовой сети PlanCoin 2.0 (plancoin-2-test-1). Ваши ключи и 24 слова создаются строго внутри вашего браузера и никогда не отправляются на сервер. Сейчас в сети бесплатные тестовые монеты PLAN — мы обкатываем переводы, делегирование и интерфейс перед боевым запуском (mainnet).',
    helpS2Title: '2. Как войти (3 способа)',
    helpS2Li1: 'Keplr (ПК) — подключает расширение Keplr в 1 клик и сам добавляет сеть PlanCoin 2.0.',
    helpS2Li2: 'Быстрый личный кошелёк (1 клик) — мгновенно создаёт уникальный адрес plan1... прямо в браузере (удобно на iPhone и Android). Сохраните 24 слова во вкладке «Создать (24 слова)»!',
    helpS2Li3: 'Создать (24 слова) + ПИН / Войти по словам — шифрует кошелёк в браузере (AES-GCM) и позволяет переносить адрес между ПК и телефоном.',
    helpKeplrTitle: '2.1. Пошаговая инструкция: как установить Keplr за 3 шага',
    helpKeplrIntro: 'Keplr — это официальный бесплатный кошелёк-дополнение для браузера (Chrome, Brave, Edge) и смартфона. Он нужен для работы с биржей Osmosis. Если вы просто тестируете PlanCoin 2.0, ставить его не обязательно — войдите через «Быстрый личный кошелёк».',
    keplrDescNoExt: 'Для быстрого входа ничего устанавливать НЕ нужно — нажмите зелёную кнопку ниже. Если хотите подключить Keplr (для биржи Osmosis), ниже есть простая инструкция в 3 шага.',
    keplrGuideTitle: 'Что такое Keplr и как поставить за 3 шага',
    keplrGuideIntro: 'Keplr — это бесплатный кошелёк-дополнение для браузера (Chrome, Brave, Edge) или приложение на телефон. Он нужен для работы с биржей Osmosis и всеми сетями Cosmos.',
    keplrStep1: 'Нажмите кнопку «Скачать официальный Keplr» ниже и выберите свой браузер или смартфон.',
    keplrStep2: 'Внутри Keplr создайте новый кошелёк и обязательно запишите секретные слова на бумагу.',
    keplrStep3: 'Вернитесь сюда и обновите страницу — кнопка «Подключить Keplr в 1 клик» сама добавит сеть PlanCoin 2.0.',
    btnInstallKeplr: 'Скачать официальный Keplr (keplr.app)',
    btnOpenKeplrHelp: 'Открыть полную справку',
    helpS3Title: '3. Что делает каждая вкладка и кнопка',
    helpS3Li1: 'Кошелёк — баланс, кнопка «+100 PLAN Кран» (бесплатные тестовые монеты раз в 20 сек), перевод за 5 сек, QR-код получения, история входящих и исходящих операций.',
    helpS3Li2: 'Тестовое делегирование — от 1 PLAN. «Включить делегирование» ставит монеты на валидатор, «Реинвест» вручную забирает награды и докладывает в работу (в обычном кошельке раз в 12 ч, без авто-ботов), «Забрать награды» переводит их на баланс, «Вывести (21 день)» запускает разморозку.',
    helpS3Li3: 'Возврат 2022 — статус управляемого Фонда Возврата (4 000 000 PLAN в делегировании) и ваш паспорт 1:1.',
    helpS3Li4: 'Голосование — ончейн-голосование (x/gov) по параметрам сети и снижению эмиссии вплоть до 0%.',
    helpS3Li5: 'Биржа Osmosis — форма прямого межсетевого моста IBC (заработает с живым каналом Osmosis после mainnet).',
    helpS3Li6: 'Эксплорер — живые блоки (шаг ровно 5 секунд) и активные серверы-валидаторы.',
    helpS4Title: '4. Частые вопросы (FAQ) и подсказки',
    helpQ1: 'Зачем нужна комиссия 0.002–0.005 PLAN?',
    helpA1: 'Это защита сети от спама: не отправляйте «всё до копейки» в делегирование, всегда оставляйте хотя бы 0.05 PLAN на комиссии.',
    helpQ2: 'Почему вывод из делегирования идёт 21 день?',
    helpA2: 'Это мировой стандарт безопасности Cosmos PoS — защищает курс от резкой паники и валидаторов от атак.',
    helpQ3: 'Как пользоваться подсказками «?»',
    helpA3: 'На компьютере просто наведите курсор на кнопку или значок «?». На телефоне нажмите на кружок «?» — подсказка откроется прямо поверх экрана.',
    helpQ4: 'Тестовые монеты перенесутся в боевую сеть?',
    helpA4: 'Нет, монеты крана нужны только для проверки удобства и поиска ошибок. Настоящие балансы будут начислены в сети mainnet (plancoin-1).',
    helpQ5: 'Куда деваются награды при новой докладке в делегирование?',
    helpA5: 'По стандарту Cosmos SDK (x/distribution) при докладке на того же валидатора сеть автоматически выплачивает все накопленные награды на ваш Свободный баланс. Они не пропадают и не сгорают.',
    btnCloseHelp: 'Понятно, закрыть',
    tipScanQr: 'Сканировать QR-код адреса получателя камерой или загрузить скриншот.',
    dlgQrScanTitle: 'Сканировать QR получателя',
    qrScanHint: 'Наведите камеру на QR-код plan1... или загрузите скриншот из галереи.',
    qrScanNoApi: 'Живое сканирование камерой недоступно в этом браузере — загрузите фото или скриншот с QR.',
    qrScanSuccess: 'Адрес из QR подставлен:',
    qrScanNotFound: 'Адрес plan1... на изображении не найден. Попробуйте более чёткий кадр или скриншот.',
    btnQrFromImage: 'Загрузить фото / скриншот с QR',
    autoClaimNotice: 'При докладке накопленные +{amount} PLAN автоматически зачислятся на ваш Свободный баланс (стандарт Cosmos).',
    stakeOkWithAutoClaim: 'Награды +{amount} PLAN автоматически переведены на Свободный баланс!',
    unlockShort: 'Разблокировать',
    tier1Title: 'Тестовое делегирование',
    tier1Sub: 'Уровень 1 • от 1 PLAN • Keplr 100%',
    perMonth: '/ мес',
    stakedNowLbl: 'В делегировании сейчас:',
    unbondingLbl: 'Размораживается (21 дн.):',
    pendingRewardLbl: 'Награды к сбору:',
    autoMineLbl: 'Авто-подсказка делегирования после крана',
    btnStartMining: 'Делегировать',
    btnReinvest1Click: 'Реинвест',
    btnClaimRewards: 'Забрать награды',
    continuityBadge: 'Официальное правопреемство 1:1 (PLA / XPL → PLAN)',
    balanceLabel: 'Свободный баланс PlanCoin 2.0',
    walletNotConnected: 'Кошелёк не подключён',
    walletKeplr: 'Keplr подключён',
    walletPersonal: 'Личный кошелёк BIP-39',
    walletQuickTemp: 'Временный кошелёк (до закрытия)',
    tempBannerText: 'Временный режим: переживает обновление вкладки, но пропадёт при закрытии браузера. Сохраните 24 слова и ПИН!',
    btnSaveTempWallet: 'Сохранить 24 слова и ПИН',
    connectPrompt: 'Нажмите «Подключить» для входа',
    btnSendPlan: 'Отправить PLAN',
    btnReceiveQr: 'Получить (QR)',
    btnFaucet: '+100 PLAN Кран',
    tier2CardTitle: 'Биржа Osmosis и Мост IBC',
    tier2CardSub: 'Прямой обмен PLAN ⇄ USDC без посредников',
    gateBadge: 'PLAN / USDC',
    tier2Explain: 'Отправляйте монеты PLAN напрямую на децентрализованную биржу Osmosis либо управляйте параметрами сети через открытое голосование держателей.',
    openValidatorPool: 'Открыть мост на биржу',
    quickSendTitle: 'Мгновенный перевод PLAN',
    quickSendSub: 'Подпись строго внутри вашего устройства (BIP-39 / Keplr)',
    lblRecipient: 'Адрес получателя (plan1...)',
    lblAmount: 'Сумма PLAN',
    lblMemo: 'Примечание (Memo)',
    memoPh: 'Необязательно',
    feeLabel: 'Комиссия сети:',
    btnSignAndSend: 'Подписать и отправить',
    recentTxTitle: 'История операций кошелька',
    kpiHeight: 'Высота:',
    kpiSupply: 'В делегировании сети:',
    kpiVals: 'Узлы 24/7:',
    blockWord: 'Блок',
    secWord: 'сек',
    onlineWord: 'в сети',
    emptyTxs: 'Подключите кошелёк и нажмите «+100 PLAN Кран» для первой тестовой транзакции',
    waitingBlocks: 'Ожидание блоков...',
    noValidators: 'Нет активных валидаторов',
    claimKicker: 'МОДУЛЬ X/CLAIM • СРЕЗ БАЗЫ ДО АПРЕЛЯ 2022 (1:1)',
    claimHeader: 'Управляемый и Майнящий Фонд Возврата (4 000 000 PLAN)',
    claimDesc: 'Все монеты Фонда Возврата активно работают на валидаторах сети, добывая ликвидность в Стратегический Резерв. Выплаты держателям 2022 года идут плавно в течение 3 лет (12 кварталов) либо ускоряются 1:1 через работу Оператором. Авто-сжигания нет.',
    claimStakedLbl: 'Фонд в тестовом делегировании',
    claimBufferLbl: 'Жидкий буфер выдачи',
    claimPaidLbl: 'Уже выдано на руки',
    myClaimCardTitle: 'Мой паспорт возврата 2022',
    claimTotalLbl: 'Начислено 1:1:',
    claimVestedLbl: 'Разморожено по графику (3 года):',
    claimOpLbl: 'Разморожено работой Оператора:',
    claimAlreadyLbl: 'Уже получено:',
    claimReadyLbl: 'Доступно к выводу сейчас:',
    btnClaimNow: 'Получить размороженные PLAN',
    claimRulesTitle: 'Как ускорить разморозку своего баланса 2022',
    cStep1Title: 'Базовый трёхлетний график (12 кварталов)',
    cStep1Desc: 'Каждые 90 дней автоматически открывается 1/12 подтверждённого баланса 2022 года — без обвала биржевого курса и паники.',
    cStep2Title: 'Ускорение 1:1 через статус Оператора экосистемы',
    cStep2Desc: 'Подтверждённые операторы экосистемы получают ускоренную разморозку 1:1 за реальную работу и поддержку сети.',
    cStep3Title: 'Ноль авто-сжигания — 100% в Стратегический Резерв',
    cStep3Desc: 'Ни одна монета не уничтожается автоматически: свободные резервы работают на устойчивость курса и обеспечение сообщества.',
    claimNotReg: 'Не зарегистрирован',
    govKicker: 'МОДУЛЬ COSMOS X/GOV • ОНЧЕЙН-ДЕМОКРАТИЯ',
    govHeader: 'Голосование Сети и Регулятор Эмиссии (до 0%)',
    govDesc: 'Держатели застейканных PLAN и валидаторы напрямую голосуют за параметры сети, плавное снижение ставки эмиссии по мере роста мирового оборота (вплоть до 0%) и обновления протокола.',
    activePropsTitle: 'Предложения на голосовании (x/gov)',
    govEmpty: 'Активных голосований сейчас нет — параметры эмиссии работают в штатном режиме (рычаг снижения вплоть до 0% готов).',
    govVoteBoxTitle: 'Отдать голос по предложению',
    lblPropId: 'Номер предложения (Proposal ID)',
    lblVoteChoice: 'Решение',
    optYes: 'ЗА (VOTE_OPTION_YES)',
    optNo: 'ПРОТИВ (VOTE_OPTION_NO)',
    optAbstain: 'ВОЗДЕРЖАЛСЯ (ABSTAIN)',
    optVeto: 'ВЕТО (NO_WITH_VETO)',
    btnCastVote: 'Подписать и отправить голос',
    bridgeHeader: 'Прямой Межсетевой Мост PlanCoin 2.0 ⇄ Osmosis DEX',
    bridgeDesc: 'Без посредников и централизованных бирж. Отправляйте PLAN напрямую в пул PLAN / USDC на децентрализованной бирже Osmosis с автоматическим возвратом (auto-refund) при таймауте 15 минут.',
    ibcFormTitle: 'Отправить PLAN на биржу Osmosis (IBC)',
    lblIbcChannel: 'Канал IBC (Source Channel)',
    lblOsmoAddr: 'Ваш адрес в сети Osmosis (osmo1...)',
    btnSendIbc: 'Отправить через мост IBC',
    ibcSpecsTitle: 'Паспорт биржевой интеграции',
    specTickerLbl: 'Биржевой тикер:',
    specStdLbl: 'Стандарт моста:',
    specPairLbl: 'Основная пара:',
    specWalletsLbl: 'Кошельки:',
    liveBlocksTitle: 'Живая лента блоков (шаг 5.0 секунд)',
    activeValsTitle: 'Активные серверы-валидаторы',
    dlgWalletTitle: 'Вход в кошелёк PlanCoin 2.0 (PLAN)',
    wtabKeplr: 'Keplr / Быстрый',
    wtabCreate: 'Создать (24 слова)',
    wtabImport: 'Войти по словам',
    keplrDesc: 'Подключите расширение Keplr в 1 клик (сеть PlanCoin 2.0 добавится автоматически) либо создайте личный кошелёк из 24 слов. На смартфоне удобно войти через «Быстрый личный кошелёк».',
    btnConnectKeplr: 'Подключить Keplr в 1 клик',
    btnQuickPersonal: 'Быстрый личный кошелёк (1 клик)',
    btnUnlockSaved: 'Открыть сохранённый в браузере кошелёк',
    btnDisconnect: 'Выйти из кошелька',
    createDesc: 'Фраза из 24 слов создаётся строго внутри вашего браузера и никогда не уходит на сервер. Обязательно скопируйте и сохраните её!',
    lblPreviewAddr: 'Адрес:',
    btnCopyMnemonic: 'Скопировать 24 слова',
    pinLabel: 'ПИН-код шифрования AES-GCM (4+ символа)',
    btnRegen: 'Новые 24 слова',
    btnActivateNew: 'Сохранить и войти',
    lblMnemonic: 'Фраза BIP-39 (12 или 24 слова)',
    pinOptLabel: 'ПИН-код для локального шифрования (необязательно)',
    btnImportWallet: 'Войти в кошелёк',
    lblEnterPin: 'ПИН-код от сохранённого кошелька',
    btnUnlock: 'Расшифровать',
    dlgReceiveTitle: 'Получить PlanCoin 2.0 (PLAN)',
    btnCopyAddr: 'Скопировать адрес',
    dlgStakingTitle: 'Тестовое делегирование (Уровень 1)',
    stabDelegate: 'Включить делегирование',
    stabUndelegate: 'Вывести (21 день)',
    lblValidator: 'Валидатор',
    lblStakeAmt: 'Сумма для делегирования (от 1 PLAN)',
    btnDelegate: 'Отправить в делегирование',
    unstakeDesc: 'После запроса на вывод монеты размораживаются в сети ровно 21 день (стандарт безопасности Cosmos), после чего автоматически возвращаются на свободный баланс.',
    lblUnstakeAmt: 'Сумма вывода из делегирования',
    btnUndelegate: 'Начать разморозку (21 дн.)',
    msgTxIn: 'Получено',
    msgTxOut: 'Отправлено',
    msgTxStake: 'В делегирование',
    msgTxUnstake: 'Разморозка',
    msgTxReward: 'Сбор наград',
    msgTxReinvest: 'Реинвест',
    msgTxVote: 'Голос x/gov',
    msgTxIbc: 'Мост IBC',
    msgTxClaim: 'Выплата 2022',
    msgTxFailed: 'Ошибка',
    toastCopied: 'Скопировано',
    toastCopyErr: 'Не удалось скопировать — выделите текст вручную',
    toastInstallKeplr: 'Keplr ещё не установлен — откройте инструкцию «3 шага» ниже или войдите сразу через «Быстрый личный кошелёк».',
    toastKeplrOk: 'Keplr подключён к',
    toastQuickCreated: 'Создан временный кошелёк! Он переживёт обновление вкладки — сохраните 24 слова и ПИН.',
    toastSavedPermanent: 'Кошелёк зашифрован и сохранён в браузере навсегда!',
    toastSessionRestored: 'Восстановлен ваш временный кошелёк',
    toastFaucetReq: 'Запрашиваем +100 PLAN из тестового крана...',
    toastFaucetOk: '+100 PLAN отправлено! Появится за 5 сек.',
    toastMinReward: 'Накопите минимум 0.001 PLAN наград',
    toastNeedFee: 'Недостаточно PLAN для комиссии сети',
    toastGasReserved: 'Оставлено 0.05 PLAN на свободном балансе для комиссий сбора наград',
    toastBadAmount: 'Введите корректную сумму больше нуля',
    toastLowBal: 'Недостаточно свободного баланса PLAN (с учётом комиссии)',
    toastLowStake: 'Сумма вывода превышает ваш активный стейк',
    toastBadPlanAddr: 'Нужен корректный адрес формата plan1...',
    toastBadOsmoAddr: 'Нужен корректный адрес Osmosis формата osmo1...',
    toastNoVal: 'Нет активного валидатора',
    toastPinMin: 'ПИН-код должен быть от 4 символов',
    toastBadPin: 'Неверный ПИН-код',
    toastBadMnemonic: 'Проверьте фразу BIP-39 (нужно 12 или 24 английских слова)',
    toastNeedHttps: 'Локальное шифрование браузера доступно только по HTTPS',
    toastReinvestOk: 'Реинвест выполнен в блоке',
    toastReinvestCooldown: 'Ручной реинвест в обычном кошельке доступен раз в 12 часов. Осталось:',
    toastRewardOk: 'Награды собраны в блоке',
    toastSentOk: 'Отправлено в блоке',
    toastStakeOk: 'Отправлено в делегирование в блоке',
    toastUnstakeOk: 'Разморозка (21 дн.) запущена в блоке',
    toastVoteOk: 'Голос учтён в блоке',
    toastIbcOk: 'IBC-перевод отправлен в блоке',
    toastClaimOk: 'Выплата получена в блоке',
    toastBadPropId: 'Введите корректный номер предложения (>= 1)',
    tipPrivacyEye: 'Скрыть или показать ваши суммы баланса на экране (удобно при показе экрана).',
    calcTitle: 'Ориентир по текущей ставке сети:',
    calcDay: 'В день',
    calcMonth: 'В месяц',
    calcYear: 'За год',
    expTotalSupplyLbl: 'Всего монет (Total)',
    expCircSupplyLbl: 'В обороте (Circulating)',
    expBondedLbl: 'В делегировании',
    expClaimVaultLbl: 'Фонд Возврата 2022',
    expSearchTitle: 'Поиск по блокчейну PlanCoin 2.0',
    expQuickMyAddr: 'Мой адрес',
    expQuickLastBlock: 'Последний блок',
    expSearchPlaceholder: 'Адрес plan1..., хеш транзакции (64 символа) или номер блока...',
    expSearchBtn: 'Найти',
    expShareBtn: 'Поделиться ссылкой',
    expLatestTxsTitle: 'Последние транзакции сети',
    expClickHint: 'Нажмите на строку для просмотра квитанции',
    expLoading: 'Ищем в блокчейне...',
    expNotFound: 'По этому запросу в сети ничего не найдено.',
    expBadQuery: 'Введите адрес plan1..., 64-значный хеш транзакции или номер блока.',
    expTitleTx: 'Квитанция транзакции',
    expTitleAddr: 'Паспорт адреса',
    expTitleBlock: 'Блок сети',
    expStatusOk: 'Подтверждено в сети',
    expStatusErr: 'Отклонено сетью',
    expLblStatus: 'Статус',
    expLblHash: 'Хеш транзакции (TX)',
    expLblHeight: 'Номер блока',
    expLblTime: 'Дата и время',
    expLblType: 'Тип операции',
    expLblAmount: 'Сумма',
    expLblFee: 'Комиссия сети',
    expLblMemo: 'Примечание (Memo)',
    expLblFrom: 'Отправитель',
    expLblTo: 'Получатель / Валидатор',
    expLblBal: 'Свободный баланс',
    expLblDel: 'В делегировании',
    expLblRew: 'Награды к сбору',
    expLblAddrTxs: 'Последние операции адреса',
    expLblBlockTxs: 'Транзакции внутри блока',
    expNoTxsInBlock: 'В этом блоке пользовательских транзакций нет (пустой блок консенсуса).',
    expNoTxsAddr: 'По этому адресу транзакций пока нет.',
    expLinkCopied: 'Прямая ссылка скопирована!',
  },
  en: {
    navWallet: 'Wallet',
    navClaim: '2022 Claim',
    navGov: 'Governance',
    navBridge: 'Osmosis DEX',
    navExplorer: 'Explorer',
    connectWallet: 'Connect',
    btnHelp: 'Guide',
    tipHelpBtn: 'Open full guide: what this wallet is, how to log in, what to test, and FAQ.',
    tipNetPill: 'Active PlanCoin 2.0 testnet. A new block is produced every 5 seconds.',
    tipNavWallet: 'Main view: PLAN balance, +100 free faucet, transfers, delegation, and tx history.',
    tipNavClaim: '2022 holder passport: 4,000,000 PLAN vault in delegation and 1:1 release schedule.',
    tipNavGov: 'On-chain network governance (x/gov): parameters and emission reduction down to 0%.',
    tipNavBridge: 'Native IBC bridge for direct PLAN / USDC swaps on Osmosis DEX.',
    tipNavExplorer: 'Live block feed (5s step) and active validator servers.',
    tipConnectBtn: 'Sign in with Keplr, create a personal 1-click wallet, or import 24 words.',
    tipCopyAddr: 'Copy your plan1... address to share in chat or receive a transfer.',
    tipSendBtn: 'Jump to the instant PLAN transfer form (5s block confirmation).',
    tipReceiveBtn: 'Show a large QR code and full address to receive PLAN from a phone.',
    tipFaucetBtn: 'Request 100 free testnet PLAN to your address (once every 20s).',
    tipTier1Card: 'Native PoS testnet delegation from 1 PLAN. Non-custodial and 100% Keplr compatible.',
    tipAutoMine: 'Automatically prompts to stake part of your balance right after using the faucet.',
    tipStartMining: 'Open delegation dialog: delegate to a validator or start 21-day unbonding.',
    tipReinvest: 'Manual compound (once per 12h): claims & restakes rewards in 1 tx. Regular wallets require manual clicks (no auto-bots).',
    tipClaimRewards: 'Withdraw accrued delegation rewards to your liquid balance without unstaking.',
    tipMemoField: 'Optional text note attached to your transfer (visible on-chain).',
    tipFeeField: 'Small anti-spam fee paid to validators. Always leave a little PLAN for gas.',
    tipClaimStaked: 'Claim Vault coins actively mine on validators instead of sitting idle.',
    tipClaimBuffer: 'Liquid reserve ready for immediate payouts of unlocked 2022 allocations.',
    tipClaimNow: 'Withdraw currently unlocked 2022 allocation (if your address is registered).',
    tipGovVote: 'Sign and record your vote (YES / NO / ABSTAIN / VETO) on-chain.',
    tipIbcChannel: 'Open IBC channel ID between PlanCoin 2.0 and Osmosis (active after mainnet).',
    tipOsmoAddr: 'Your personal Osmosis wallet address starting with osmo1...',
    tipIbcSend: 'Send PLAN via IBC to Osmosis DEX with 15-minute auto-refund timeout.',
    tipQuickWallet: 'Creates a unique personal 24-word wallet right in your browser (great for mobile).',
    tipPinVault: 'Encrypts your 24 words locally in browser with AES-GCM (HTTPS required). Never uploaded.',
    tipUnbond21d: 'Cosmos PoS standard: unstaking takes 21 days before coins return to liquid balance.',
    helpTitle: 'PlanCoin 2.0 (PLAN) Wallet Guide',
    helpS1Title: '1. What is this wallet?',
    helpS1Text: 'This is the official non-custodial web wallet for the PlanCoin 2.0 testnet (plancoin-2-test-1). Your keys and 24-word phrase are generated strictly inside your browser and never leave your device. All coins here are free testnet PLAN used to verify transfers, delegation, and UX before mainnet.',
    helpS2Title: '2. How to log in (3 options)',
    helpS2Li1: 'Keplr (Desktop) — connects the Keplr extension in 1 click and auto-adds PlanCoin 2.0.',
    helpS2Li2: 'Quick Personal Wallet (1 Click) — instantly creates a unique plan1... address in your browser (ideal on iPhone/Android). Back up your 24 words under Create (24 words)!',
    helpS2Li3: 'Create (24 words) + PIN / Import Seed — encrypts your wallet locally (AES-GCM) and lets you restore across devices.',
    helpKeplrTitle: '2.1. Step-by-step guide: install Keplr in 3 steps',
    helpKeplrIntro: 'Keplr is the official free browser extension (Chrome, Brave, Edge) and mobile wallet required for Osmosis DEX. For quick testing of PlanCoin 2.0 you do not need to install anything — use Quick Personal Wallet.',
    keplrDescNoExt: 'No installation required — click the green button below to enter right away. If you want to use Keplr (for Osmosis DEX), follow the 3-step guide below.',
    keplrGuideTitle: 'What is Keplr and how to install it in 3 steps',
    keplrGuideIntro: 'Keplr is a free browser add-on (Chrome, Brave, Edge) and mobile app used across Osmosis DEX and all Cosmos networks.',
    keplrStep1: 'Click "Download official Keplr" below and choose your browser or phone.',
    keplrStep2: 'Create a new wallet inside Keplr and safely write down your recovery phrase on paper.',
    keplrStep3: 'Return here and refresh the page — "Connect Keplr (1 Click)" will add PlanCoin 2.0 automatically.',
    btnInstallKeplr: 'Download official Keplr (keplr.app)',
    btnOpenKeplrHelp: 'Open full guide',
    helpS3Title: '3. Tabs & buttons overview',
    helpS3Li1: 'Wallet — balance, +100 PLAN Faucet (every 20s), 5s transfer, Receive QR, incoming & outgoing history.',
    helpS3Li2: 'Testnet Delegation — from 1 PLAN. Delegate assigns tokens to a validator, Compound manually claims & restakes in 1 tx (once every 12h in regular wallets, no auto-bots), Claim Rewards withdraws yield, Unstake (21d) starts unbonding.',
    helpS3Li3: '2022 Claim — status of the managed Claim Vault (4,000,000 PLAN in delegation) and your 1:1 passport.',
    helpS3Li4: 'Governance — on-chain x/gov voting on network parameters and emission regulator down to 0%.',
    helpS3Li5: 'Osmosis DEX — direct IBC cross-chain transfer form (live channel activates after mainnet).',
    helpS3Li6: 'Explorer — live 5-second blocks and active validator nodes.',
    helpS4Title: '4. FAQ & Tooltips',
    helpQ1: 'Why is there a 0.002–0.005 PLAN fee?',
    helpA1: 'Anti-spam protection for validators. Always leave at least 0.05 PLAN liquid for fees.',
    helpQ2: 'Why does unstaking take 21 days?',
    helpA2: 'Standard Cosmos PoS security protecting network stability and validator consensus.',
    helpQ3: 'How do "?" tooltips work?',
    helpA3: 'On desktop, hover over any button or "?". On mobile, tap the "?" circle to pop up the hint on top of any dialog.',
    helpQ4: 'Do testnet coins carry over to mainnet?',
    helpA4: 'No, faucet coins are strictly for testing. Real balances will be issued on mainnet (plancoin-1).',
    helpQ5: 'Where do pending rewards go when I add more stake?',
    helpA5: 'Per the Cosmos SDK standard (x/distribution), delegating more to the same validator automatically claims all pending rewards straight into your Available Balance. Nothing is lost or burned.',
    btnCloseHelp: 'Got it, close',
    tipScanQr: 'Scan a recipient QR code with your camera or upload a screenshot.',
    dlgQrScanTitle: 'Scan Recipient QR',
    qrScanHint: 'Point your camera at a plan1... QR code or upload a screenshot from your gallery.',
    qrScanNoApi: 'Live camera QR scanning is unavailable in this browser — upload a photo or screenshot instead.',
    qrScanSuccess: 'Address filled from QR:',
    qrScanNotFound: 'No plan1... address found in this image. Try a clearer photo or screenshot.',
    btnQrFromImage: 'Upload Photo / QR Screenshot',
    autoClaimNotice: 'When adding stake, your pending +{amount} PLAN rewards will automatically move to your Available Balance (Cosmos standard).',
    stakeOkWithAutoClaim: 'Pending +{amount} PLAN rewards auto-claimed to your Available Balance!',
    unlockShort: 'Unlock',
    tier1Title: 'Testnet Delegation',
    tier1Sub: 'Tier 1 • from 1 PLAN • Keplr 100%',
    perMonth: '/ mo',
    stakedNowLbl: 'In Delegation:',
    unbondingLbl: 'Unbonding (21d):',
    pendingRewardLbl: 'Delegation Rewards:',
    autoMineLbl: 'Suggest delegation right after faucet',
    btnStartMining: 'Delegate',
    btnReinvest1Click: 'Compound',
    btnClaimRewards: 'Claim Rewards',
    continuityBadge: 'Official 1:1 Continuity (PLA / XPL → PLAN)',
    balanceLabel: 'Available PlanCoin 2.0 Balance',
    walletNotConnected: 'Wallet not connected',
    walletKeplr: 'Keplr Connected',
    walletPersonal: 'Personal BIP-39 Vault',
    walletQuickTemp: 'Temporary Wallet (session only)',
    tempBannerText: 'Temporary session: survives refresh, but clears when browser closes. Back up your 24 words & PIN!',
    btnSaveTempWallet: 'Back up 24 words & PIN',
    connectPrompt: 'Click Connect to enter',
    btnSendPlan: 'Send PLAN',
    btnReceiveQr: 'Receive (QR)',
    btnFaucet: '+100 PLAN Faucet',
    tier2CardTitle: 'Osmosis DEX & IBC Bridge',
    tier2CardSub: 'Direct PLAN ⇄ USDC Cross-Chain Swap',
    gateBadge: 'PLAN / USDC',
    tier2Explain: 'Transfer PLAN directly across IBC to Osmosis DEX liquidity pools or participate in on-chain network governance.',
    openValidatorPool: 'Open Osmosis Bridge',
    quickSendTitle: 'Instant PLAN Transfer',
    quickSendSub: 'Signed strictly on your device (BIP-39 / Keplr)',
    lblRecipient: 'Recipient Address (plan1...)',
    lblAmount: 'Amount PLAN',
    lblMemo: 'Memo',
    memoPh: 'Optional',
    feeLabel: 'Network fee:',
    btnSignAndSend: 'Sign & Broadcast',
    recentTxTitle: 'Recent Wallet Activity',
    kpiHeight: 'Height:',
    kpiSupply: 'Network Staked:',
    kpiVals: '24/7 Nodes:',
    blockWord: 'Block',
    secWord: 's',
    onlineWord: 'online',
    emptyTxs: 'Connect wallet and request +100 PLAN from faucet to test live blocks',
    waitingBlocks: 'Waiting for blocks...',
    noValidators: 'No active validators',
    claimKicker: 'X/CLAIM MODULE • PRE-APRIL 2022 SNAPSHOT (1:1)',
    claimHeader: 'Managed Claim Vault (4,000,000 PLAN)',
    claimDesc: 'All Claim Vault coins actively mine on network validators, directing rewards into the Strategic Reserve. Verified 2022 allocations unlock smoothly over 3 years (12 quarters) or accelerate 1:1 for ecosystem operators. Zero auto-burn.',
    claimStakedLbl: 'Vault in Delegation',
    claimBufferLbl: 'Liquid Payout Buffer',
    claimPaidLbl: 'Total Claimed',
    myClaimCardTitle: 'My 2022 Claim Passport',
    claimTotalLbl: 'Allocated 1:1:',
    claimVestedLbl: 'Vested (3-year schedule):',
    claimOpLbl: 'Operator-unlocked:',
    claimAlreadyLbl: 'Already claimed:',
    claimReadyLbl: 'Claimable now:',
    btnClaimNow: 'Claim Unlocked PLAN',
    claimRulesTitle: 'How to accelerate your 2022 allocation',
    cStep1Title: 'Base 3-year schedule (12 quarters)',
    cStep1Desc: 'Every 90 days 1/12 of your verified 2022 balance unlocks automatically — protecting market stability.',
    cStep2Title: '1:1 acceleration as an ecosystem operator',
    cStep2Desc: 'Certified ecosystem operators unlock balances 1:1 through verified real-world network operations.',
    cStep3Title: 'Zero auto-burn — 100% Strategic Reserve',
    cStep3Desc: 'No coin is automatically destroyed: unused reserves strengthen liquidity and community backing.',
    claimNotReg: 'Not registered',
    govKicker: 'COSMOS X/GOV • ON-CHAIN DEMOCRACY',
    govHeader: 'Network Governance & Emission Regulator (down to 0%)',
    govDesc: 'Staked PLAN holders and validators vote directly on network parameters, smooth emission reduction down to 0% as real turnover grows, and protocol upgrades.',
    activePropsTitle: 'Active Proposals (x/gov)',
    govEmpty: 'No active proposals right now — emission parameters run on defaults (0% regulator ready).',
    govVoteBoxTitle: 'Cast Your Vote',
    lblPropId: 'Proposal ID',
    lblVoteChoice: 'Vote Option',
    optYes: 'YES (VOTE_OPTION_YES)',
    optNo: 'NO (VOTE_OPTION_NO)',
    optAbstain: 'ABSTAIN',
    optVeto: 'NO WITH VETO',
    btnCastVote: 'Sign & Cast Vote',
    bridgeHeader: 'Direct Cross-Chain Bridge PlanCoin 2.0 ⇄ Osmosis DEX',
    bridgeDesc: 'No middlemen or centralized exchanges. Send PLAN directly to the PLAN / USDC pool on Osmosis DEX with 15-minute auto-refund timeout protection.',
    ibcFormTitle: 'Send PLAN to Osmosis DEX (IBC)',
    lblIbcChannel: 'IBC Source Channel',
    lblOsmoAddr: 'Your Osmosis Address (osmo1...)',
    btnSendIbc: 'Send via IBC Bridge',
    ibcSpecsTitle: 'DEX Integration Specs',
    specTickerLbl: 'Ticker:',
    specStdLbl: 'Bridge Standard:',
    specPairLbl: 'Primary Pair:',
    specWalletsLbl: 'Wallets:',
    liveBlocksTitle: 'Live Block Feed (5.0s step)',
    activeValsTitle: 'Active Validator Nodes',
    dlgWalletTitle: 'Connect PlanCoin 2.0 (PLAN) Wallet',
    wtabKeplr: 'Keplr / Quick',
    wtabCreate: 'Create (24 words)',
    wtabImport: 'Import Seed',
    keplrDesc: 'Connect Keplr in 1 click (PlanCoin 2.0 chain is added automatically) or create a personal 24-word wallet. On mobile, use Quick Personal Wallet.',
    btnConnectKeplr: 'Connect Keplr (1 Click)',
    btnQuickPersonal: 'Quick Personal Wallet (1 Click)',
    btnUnlockSaved: 'Unlock Saved Browser Wallet',
    btnDisconnect: 'Disconnect Wallet',
    createDesc: 'Your 24-word phrase is generated strictly inside your browser and never leaves your device. Copy and save it safely!',
    lblPreviewAddr: 'Address:',
    btnCopyMnemonic: 'Copy 24 Words',
    pinLabel: 'AES-GCM Encryption PIN (4+ chars)',
    btnRegen: 'New 24 Words',
    btnActivateNew: 'Save & Enter',
    lblMnemonic: 'BIP-39 Seed Phrase (12 or 24 words)',
    pinOptLabel: 'PIN for local encryption (optional)',
    btnImportWallet: 'Import & Enter',
    lblEnterPin: 'PIN for saved wallet',
    btnUnlock: 'Unlock',
    dlgReceiveTitle: 'Receive PlanCoin 2.0 (PLAN)',
    btnCopyAddr: 'Copy Address',
    dlgStakingTitle: 'Tier-1 Testnet Delegation',
    stabDelegate: 'Delegate',
    stabUndelegate: 'Unstake (21 days)',
    lblValidator: 'Validator',
    lblStakeAmt: 'Amount to stake (from 1 PLAN)',
    btnDelegate: 'Delegate',
    unstakeDesc: 'After requesting unstake, coins unbond for exactly 21 days (Cosmos security standard) and then return automatically to your available balance.',
    lblUnstakeAmt: 'Amount to unstake',
    btnUndelegate: 'Start Unbonding (21d)',
    msgTxIn: 'Received',
    msgTxOut: 'Sent',
    msgTxStake: 'Staked',
    msgTxUnstake: 'Unbonding',
    msgTxReward: 'Rewards',
    msgTxReinvest: 'Compound',
    msgTxVote: 'Gov Vote',
    msgTxIbc: 'IBC Transfer',
    msgTxClaim: '2022 Claim',
    msgTxFailed: 'Failed',
    toastCopied: 'Copied',
    toastCopyErr: 'Copy failed — please copy manually',
    toastInstallKeplr: 'Keplr is not installed yet — check the 3-step guide below or enter immediately via Quick Personal Wallet.',
    toastKeplrOk: 'Keplr connected to',
    toastQuickCreated: 'Temporary wallet created! Survives refresh — back up your 24 words & PIN.',
    toastSavedPermanent: 'Wallet encrypted & permanently saved in browser!',
    toastSessionRestored: 'Temporary wallet session restored',
    toastFaucetReq: 'Requesting +100 PLAN from testnet faucet...',
    toastFaucetOk: '+100 PLAN sent! Arriving in ~5s.',
    toastMinReward: 'Accrue at least 0.001 PLAN rewards first',
    toastNeedFee: 'Insufficient PLAN for network fee',
    toastGasReserved: 'Kept 0.05 PLAN liquid reserve for future reward-claim fees',
    toastBadAmount: 'Enter a valid amount greater than zero',
    toastLowBal: 'Insufficient available PLAN balance (incl. fee)',
    toastLowStake: 'Unstake amount exceeds your staked balance',
    toastBadPlanAddr: 'Valid plan1... address required',
    toastBadOsmoAddr: 'Valid osmo1... Osmosis address required',
    toastNoVal: 'No active validator available',
    toastPinMin: 'PIN must be at least 4 characters',
    toastBadPin: 'Incorrect PIN',
    toastBadMnemonic: 'Check your BIP-39 phrase (12 or 24 English words)',
    toastNeedHttps: 'Browser encryption requires HTTPS',
    toastReinvestOk: 'Compounded in block',
    toastReinvestCooldown: 'Manual compound in regular wallets is allowed once every 12 hours. Remaining:',
    toastRewardOk: 'Rewards claimed in block',
    toastSentOk: 'Sent in block',
    toastStakeOk: 'Staked in block',
    toastUnstakeOk: 'Unbonding (21d) started in block',
    toastVoteOk: 'Vote recorded in block',
    toastIbcOk: 'IBC transfer sent in block',
    toastClaimOk: 'Claim received in block',
    toastBadPropId: 'Enter a valid Proposal ID (>= 1)',
    tipPrivacyEye: 'Hide or show your balances on screen (handy for screen-sharing).',
    calcTitle: 'Estimated rewards at current network APR:',
    calcDay: 'Per day',
    calcMonth: 'Per month',
    calcYear: 'Per year',
    expTotalSupplyLbl: 'Total Supply',
    expCircSupplyLbl: 'Circulating Supply',
    expBondedLbl: 'Bonded Ratio',
    expClaimVaultLbl: '2022 Claim Vault',
    expSearchTitle: 'Search PlanCoin 2.0 Blockchain',
    expQuickMyAddr: 'My address',
    expQuickLastBlock: 'Latest block',
    expSearchPlaceholder: 'plan1... address, 64-char tx hash, or block height...',
    expSearchBtn: 'Search',
    expShareBtn: 'Copy link',
    expLatestTxsTitle: 'Latest Network Transactions',
    expClickHint: 'Click any row to view full receipt',
    expLoading: 'Querying blockchain...',
    expNotFound: 'Nothing found on chain for this query.',
    expBadQuery: 'Enter a valid plan1... address, 64-char tx hash, or block height.',
    expTitleTx: 'Transaction Receipt',
    expTitleAddr: 'Address Overview',
    expTitleBlock: 'Block Details',
    expStatusOk: 'Confirmed on chain',
    expStatusErr: 'Failed on chain',
    expLblStatus: 'Status',
    expLblHash: 'Transaction Hash',
    expLblHeight: 'Block Height',
    expLblTime: 'Timestamp',
    expLblType: 'Operation',
    expLblAmount: 'Amount',
    expLblFee: 'Network Fee',
    expLblMemo: 'Memo',
    expLblFrom: 'From',
    expLblTo: 'To / Validator',
    expLblBal: 'Available Balance',
    expLblDel: 'Delegated',
    expLblRew: 'Pending Rewards',
    expLblAddrTxs: 'Recent Address Transactions',
    expLblBlockTxs: 'Transactions in Block',
    expNoTxsInBlock: 'No user transactions in this block.',
    expNoTxsAddr: 'No transactions found for this address yet.',
    expLinkCopied: 'Direct link copied!',
  },
  zh: {
    navWallet: '钱包与委托',
    navClaim: '2022 兑付',
    navGov: '社区治理',
    navBridge: 'Osmosis 交易',
    navExplorer: '区块浏览器',
    connectWallet: '连接钱包',
    btnHelp: '帮助',
    tipHelpBtn: '打开完整指南：钱包介绍、登录方式、测试步骤与常见问题。',
    tipNetPill: 'PlanCoin 2.0 测试网运行中，每 5 秒生成一个新区块。',
    tipNavWallet: '主界面：PLAN 余额、+100 测试水龙头、转账、委托与交易记录。',
    tipNavClaim: '2022 历史持有人档案：4,000,000 PLAN 基金质押委托与 1:1 释放计划。',
    tipNavGov: '链上治理 (x/gov)：投票调整参数及将通胀率平滑降至 0%。',
    tipNavBridge: 'IBC 原生跨链桥，直连 Osmosis 去中心化交易所 PLAN / USDC 池。',
    tipNavExplorer: '实时区块浏览器（5 秒出块）与在线验证节点列表。',
    tipConnectBtn: '使用 Keplr 插件登录、一键生成个人钱包或通过 24 助记词导入。',
    tipCopyAddr: '复制您的 plan1... 地址，方便发到群里或接收转账。',
    tipSendBtn: '跳转到极速转账表单（约 5 秒确认）。',
    tipReceiveBtn: '显示大号收款二维码和完整地址，方便手机扫码转账。',
    tipFaucetBtn: '免费领取 100 测试网 PLAN 到您的地址（每 20 秒一次）。',
    tipTier1Card: '1 PLAN 起即可在钱包内进行 PoS 质押委托，私钥本地保管，100% 兼容 Keplr。',
    tipAutoMine: '领取水龙头测试币后，自动弹出委托提示。',
    tipStartMining: '打开委托窗口：质押给验证节点或发起 21 天解绑。',
    tipReinvest: '手动复投（每12小时一次）：一笔交易内领取收益并复投增加质押本金。普通钱包仅限本人手动操作，禁止自动机器人。',
    tipClaimRewards: '将待领取委托奖励提取到可用余额，不影响本金质押。',
    tipMemoField: '可选转账备注（链上公开可见，例如“测试转账”）。',
    tipFeeField: '付给验证节点的防垃圾交易矿工费，请保留少量 PLAN 作为手续费。',
    tipClaimStaked: '兑付基金全部参与验证节点委托，收益进入战略储备。',
    tipClaimBuffer: '兑付基金中可随时发放已解锁 2022 额度的流动缓冲。',
    tipClaimNow: '领取当前已解锁的 2022 历史额度（仅限已登记地址）。',
    tipGovVote: '本地签名并将您的投票（赞成/反对/弃权/否决）写入区块链。',
    tipIbcChannel: 'PlanCoin 2.0 与 Osmosis 间的 IBC 通道号（主网上线后开启）。',
    tipOsmoAddr: '您的 Osmosis 钱包地址（以 osmo1... 开头）。',
    tipIbcSend: '通过 IBC 发送 PLAN 至 Osmosis，享 15 分钟超时自动退回保护。',
    tipQuickWallet: '在浏览器本地立即生成专属 24 词钱包（适合手机端快速测试）。',
    tipPinVault: '使用 AES-GCM 在本地加密保存 24 个助记词（需 HTTPS），永不上传服务器。',
    tipUnbond21d: 'Cosmos PoS 安全标准：解绑需等待 21 天后自动回到可用余额。',
    helpTitle: 'PlanCoin 2.0 (PLAN) 钱包使用指南',
    helpS1Title: '1. 这是什么钱包？',
    helpS1Text: '这是 PlanCoin 2.0 测试网 (plancoin-2-test-1) 官方非托管网页钱包。您的私钥和 24 个助记词完全在浏览器本地生成，永不上传服务器。当前网络使用免费测试币 PLAN，用于在主网上线前检验转账、委托与界面体验。',
    helpS2Title: '2. 如何登录（3 种方式）',
    helpS2Li1: 'Keplr（电脑端）— 一键连接 Keplr 插件并自动添加 PlanCoin 2.0 网络。',
    helpS2Li2: '快捷个人钱包（一键生成）— 在浏览器内立即创建专属 plan1... 地址（推荐手机端）。请在“创建 (24 助记词)”中备份助记词！',
    helpS2Li3: '创建 (24 助记词) + PIN / 助记词导入 — 本地加密存储 (AES-GCM)，支持在电脑与手机间恢复。',
    helpKeplrTitle: '2.1. 新手指南：3 步安装 Keplr 钱包',
    helpKeplrIntro: 'Keplr 是官方免费的浏览器插件（Chrome、Brave、Edge）与手机钱包，用于连接 Osmosis 交易所。如仅体验 PlanCoin 2.0，无需安装任何插件，直接使用“快捷个人钱包”即可。',
    keplrDescNoExt: '无需安装任何插件，直接点击下方绿色按钮即可立即进入。如需连接 Keplr（用于 Osmosis 交易所），请查看下方 3 步简易指南。',
    keplrGuideTitle: '什么是 Keplr 以及如何 3 步安装',
    keplrGuideIntro: 'Keplr 是适用于 Chrome、Brave、Edge 浏览器与手机的免费 Cosmos 官方生态钱包，用于连接 Osmosis 去中心化交易所。',
    keplrStep1: '点击下方“下载官方 Keplr”按钮并选择您的浏览器或手机系统。',
    keplrStep2: '在 Keplr 内创建新钱包，并务必用纸笔安全抄写助记词。',
    keplrStep3: '返回本页并刷新，点击“一键连接 Keplr”即可自动添加 PlanCoin 2.0 网络。',
    btnInstallKeplr: '下载官方 Keplr (keplr.app)',
    btnOpenKeplrHelp: '查看完整帮助',
    helpS3Title: '3. 各标签页与按钮说明',
    helpS3Li1: '钱包与委托 — 余额、+100 水龙头（每 20 秒一次）、5 秒转账、收款二维码、收发历史记录。',
    helpS3Li2: '测试网委托 — 1 PLAN 起。“开启委托”委托至验证节点、“一键复投”手动领收益并复投（普通钱包每12小时一次，无自动机器人）、“领取收益”提至余额、“解绑提取 (21天)”开始解绑。',
    helpS3Li3: '2022 兑付 — 查看托管兑付基金（4,000,000 PLAN 委托中）及个人 1:1 档案。',
    helpS3Li4: '社区治理 — 链上 x/gov 投票，支持将通胀率平滑下调至 0%。',
    helpS3Li5: 'Osmosis 交易 — 原生 IBC 跨链转账表单（主网上线后开通实盘通道）。',
    helpS3Li6: '区块浏览器 — 实时 5 秒区块与在线验证节点。',
    helpS4Title: '4. 常见问题 (FAQ) 与提示',
    helpQ1: '为什么需要 0.002–0.005 PLAN 手续费？',
    helpA1: '防止网络垃圾攻击，请始终保留至少 0.05 PLAN 用于支付矿工费。',
    helpQ2: '为什么解绑需要等待 21 天？',
    helpA2: '这是 Cosmos PoS 国际安全标准，保障共识安全与市场稳定。',
    helpQ3: '如何使用“?”提示按钮？',
    helpA3: '电脑端悬停在按钮或“?”上即可显示说明；手机端点击“?”圆点即可在最上层弹出说明。',
    helpQ4: '测试币会带入主网吗？',
    helpA4: '不会，水龙头测试币仅用于体验和找 Bug，真实余额将在主网 (plancoin-1) 发放。',
    helpQ5: '追加质押时，待领取收益去哪了？',
    helpA5: '按 Cosmos SDK 标准 (x/distribution)，向同一验证节点追加质押时，待领取收益会自动发放至您的可用余额，不会丢失或销毁。',
    btnCloseHelp: '明白了，关闭',
    tipScanQr: '使用摄像头扫描接收方二维码，或上传截图识别。',
    dlgQrScanTitle: '扫描接收二维码',
    qrScanHint: '请将摄像头对准 plan1... 二维码，或从相册上传截图。',
    qrScanNoApi: '当前浏览器不支持实时摄像头扫码，请直接上传二维码图片或截图。',
    qrScanSuccess: '已从二维码填入地址：',
    qrScanNotFound: '图片中未识别到 plan1... 地址，请换一张更清晰的截图重试。',
    btnQrFromImage: '上传二维码图片 / 截图',
    autoClaimNotice: '追加质押时，待领取的 +{amount} PLAN 收益将自动转入可用余额（Cosmos 标准）。',
    stakeOkWithAutoClaim: '+{amount} PLAN 收益已自动领取至可用余额！',
    unlockShort: '解锁钱包',
    tier1Title: '测试网委托',
    tier1Sub: '一级 • 1 PLAN 起 • 100% 兼容 Keplr',
    perMonth: '/ 月',
    stakedNowLbl: '当前委托中:',
    unbondingLbl: '解绑中 (21天):',
    pendingRewardLbl: '待领取收益:',
    autoMineLbl: '领取测试币后提示开启委托',
    btnStartMining: '立即委托',
    btnReinvest1Click: '一键复投',
    btnClaimRewards: '领取收益',
    continuityBadge: '官方 1:1 升级承接声明 (PLA / XPL → PLAN)',
    balanceLabel: 'PlanCoin 2.0 可用余额',
    walletNotConnected: '未连接钱包',
    walletKeplr: 'Keplr 已连接',
    walletPersonal: '本地 BIP-39 钱包',
    walletQuickTemp: '临时钱包（关闭浏览器失效）',
    tempBannerText: '临时模式：刷新页面不会丢失，但关闭浏览器后会清空。请立即备份 24 个助记词并设置 PIN！',
    btnSaveTempWallet: '备份 24 词并设 PIN',
    connectPrompt: '点击连接钱包进入',
    btnSendPlan: '发送 PLAN',
    btnReceiveQr: '收款二维码',
    btnFaucet: '+100 PLAN 水龙头',
    tier2CardTitle: 'Osmosis 去中心化交易所与跨链桥',
    tier2CardSub: 'PLAN ⇄ USDC 原生 IBC 跨链兑换',
    gateBadge: 'PLAN / USDC',
    tier2Explain: '通过 IBC 跨链桥将 PLAN 直接发送至 Osmosis DEX 流动性池，或参与链上治理投票。',
    openValidatorPool: '打开跨链桥',
    quickSendTitle: '极速转账 PLAN',
    quickSendSub: '本地设备离线签名，私钥永不上传',
    lblRecipient: '接收地址 (plan1...)',
    lblAmount: '数量 PLAN',
    lblMemo: '备注 (Memo)',
    memoPh: '选填',
    feeLabel: '网络矿工费:',
    btnSignAndSend: '本地签名并发送',
    recentTxTitle: '钱包交易记录',
    kpiHeight: '区块高度:',
    kpiSupply: '全网委托总量:',
    kpiVals: '在线节点:',
    blockWord: '区块',
    secWord: '秒',
    onlineWord: '在线',
    emptyTxs: '连接钱包并点击 +100 PLAN 水龙头体验实时交易',
    waitingBlocks: '等待出块...',
    noValidators: '暂无活跃验证节点',
    claimKicker: 'X/CLAIM 模块 • 2022年4月前快照 (1:1)',
    claimHeader: '托管兑付基金 (4,000,000 PLAN)',
    claimDesc: '兑付基金全部参与网络验证节点委托，收益归入战略储备。2022 持有者额度按 3 年 (12 季度) 平稳释放，也可通过认证运营商加速 1:1 解锁。无自动销毁。',
    claimStakedLbl: '基金委托中',
    claimBufferLbl: '可用兑付缓冲',
    claimPaidLbl: '累计已发放',
    myClaimCardTitle: '我的 2022 兑付档案',
    claimTotalLbl: '1:1 核定总额:',
    claimVestedLbl: '已按期解锁 (3年):',
    claimOpLbl: '运营商加速解锁:',
    claimAlreadyLbl: '已领取:',
    claimReadyLbl: '当前可领:',
    btnClaimNow: '领取已解锁 PLAN',
    claimRulesTitle: '如何加速解锁 2022 历史额度',
    cStep1Title: '基础三年释放计划 (12 季度)',
    cStep1Desc: '每 90 天自动解锁 1/12 经核实额度，避免市场剧烈波动。',
    cStep2Title: '生态运营商 1:1 加速解锁',
    cStep2Desc: '经认证的生态运营商可通过实际网络服务获得 1:1 加速解锁。',
    cStep3Title: '零自动销毁 — 100% 归入战略储备',
    cStep3Desc: '不会自动销毁任何代币，闲置储备用于增强流动性与社区保障。',
    claimNotReg: '未登记',
    govKicker: 'COSMOS X/GOV • 链上民主治理',
    govHeader: '网络治理与通胀调节器 (可降至 0%)',
    govDesc: '质押 PLAN 持有者与验证节点直接对网络参数、通胀率平滑下调至 0% 及协议升级进行投票。',
    activePropsTitle: '治理提案列表 (x/gov)',
    govEmpty: '当前暂无活跃提案 — 通胀参数按默认运行（0% 调节器已就绪）。',
    govVoteBoxTitle: '提交投票',
    lblPropId: '提案编号 (Proposal ID)',
    lblVoteChoice: '投票选项',
    optYes: '赞成 (YES)',
    optNo: '反对 (NO)',
    optAbstain: '弃权 (ABSTAIN)',
    optVeto: '否决 (NO_WITH_VETO)',
    btnCastVote: '签名并提交投票',
    bridgeHeader: 'PlanCoin 2.0 ⇄ Osmosis DEX 原生跨链桥',
    bridgeDesc: '无需中心化交易所或中介。将 PLAN 直接发送至 Osmosis DEX 流动性池，享有 15 分钟超时自动退回保护。',
    ibcFormTitle: '发送 PLAN 至 Osmosis (IBC)',
    lblIbcChannel: 'IBC 源通道',
    lblOsmoAddr: '您的 Osmosis 地址 (osmo1...)',
    btnSendIbc: '通过 IBC 跨链发送',
    ibcSpecsTitle: '交易所集成参数',
    specTickerLbl: '代币代码:',
    specStdLbl: '跨链标准:',
    specPairLbl: '主要交易对:',
    specWalletsLbl: '支持钱包:',
    liveBlocksTitle: '实时区块浏览器 (5.0 秒出块)',
    activeValsTitle: '在线验证节点',
    dlgWalletTitle: '连接 PlanCoin 2.0 (PLAN) 钱包',
    wtabKeplr: 'Keplr / 快捷',
    wtabCreate: '创建 (24 助记词)',
    wtabImport: '助记词导入',
    keplrDesc: '一键连接 Keplr 插件（自动添加 PlanCoin 2.0 网络），或创建个人 24 词钱包。手机端推荐使用“快捷个人钱包”。',
    btnConnectKeplr: '一键连接 Keplr',
    btnQuickPersonal: '快捷个人钱包 (一键生成)',
    btnUnlockSaved: '解锁浏览器中保存的钱包',
    btnDisconnect: '退出钱包',
    createDesc: '24 个助记词仅在您的浏览器本地生成，永不上传服务器。请务必复制备份！',
    lblPreviewAddr: '地址:',
    btnCopyMnemonic: '复制 24 个助记词',
    pinLabel: 'AES-GCM 加密 PIN 码 (至少 4 位)',
    btnRegen: '重新生成 24 词',
    btnActivateNew: '保存并进入',
    lblMnemonic: 'BIP-39 助记词 (12 或 24 个英文单词)',
    pinOptLabel: '本地加密 PIN 码 (选填)',
    btnImportWallet: '导入并进入',
    lblEnterPin: '请输入钱包 PIN 码',
    btnUnlock: '解锁',
    dlgReceiveTitle: '接收 PlanCoin 2.0 (PLAN)',
    btnCopyAddr: '复制地址',
    dlgStakingTitle: '一级测试网委托',
    stabDelegate: '开启委托',
    stabUndelegate: '解绑提取 (21天)',
    lblValidator: '验证节点',
    lblStakeAmt: '质押数量 (1 PLAN 起)',
    btnDelegate: '立即开启委托',
    unstakeDesc: '发起解绑后需等待 21 天安全期（Cosmos 标准），到期后自动退回可用余额。',
    lblUnstakeAmt: '解绑数量',
    btnUndelegate: '开始解绑 (21天)',
    msgTxIn: '收到',
    msgTxOut: '转出',
    msgTxStake: '质押',
    msgTxUnstake: '解绑',
    msgTxReward: '领收益',
    msgTxReinvest: '复投',
    msgTxVote: '治理投票',
    msgTxIbc: 'IBC 跨链',
    msgTxClaim: '2022 兑付',
    msgTxFailed: '失败',
    toastCopied: '已复制',
    toastCopyErr: '复制失败，请手动选中复制',
    toastInstallKeplr: '尚未安装 Keplr — 请查看下方 3 步安装指南，或直接使用“快捷个人钱包”进入。',
    toastKeplrOk: 'Keplr 已连接至',
    toastQuickCreated: '已创建临时钱包！刷新不丢失，请尽快备份 24 词并设置 PIN。',
    toastSavedPermanent: '钱包已加密并永久保存至浏览器！',
    toastSessionRestored: '已恢复您的临时钱包会话',
    toastFaucetReq: '正在从测试水龙头请求 +100 PLAN...',
    toastFaucetOk: '+100 PLAN 已发出，约 5 秒到账。',
    toastMinReward: '请至少累积 0.001 PLAN 收益',
    toastNeedFee: '余额不足以支付矿工费',
    toastGasReserved: '已为您保留 0.05 PLAN 可用余额用于后续领取收益手续费',
    toastBadAmount: '请输入大于 0 的有效数量',
    toastLowBal: '可用余额不足（含手续费）',
    toastLowStake: '解绑数量超过当前质押金额',
    toastBadPlanAddr: '请输入有效的 plan1... 地址',
    toastBadOsmoAddr: '请输入有效的 osmo1... 地址',
    toastNoVal: '暂无可用验证节点',
    toastPinMin: 'PIN 码至少需要 4 位字符',
    toastBadPin: 'PIN 码错误',
    toastBadMnemonic: '请检查助记词（需要 12 或 24 个英文单词）',
    toastNeedHttps: '浏览器加密功能需要在 HTTPS 下使用',
    toastReinvestOk: '复投成功，区块',
    toastReinvestCooldown: '普通钱包手动复投每12小时开放一次，剩余时间：',
    toastRewardOk: '收益领取成功，区块',
    toastSentOk: '转账成功，区块',
    toastStakeOk: '质押成功，区块',
    toastUnstakeOk: '解绑已提交 (21天)，区块',
    toastVoteOk: '投票已记录，区块',
    toastIbcOk: 'IBC 转账已发出，区块',
    toastClaimOk: '兑付已到账，区块',
    toastBadPropId: '请输入有效的提案编号 (>= 1)',
    tipPrivacyEye: '隐藏或显示屏幕上的个人余额（适合投屏或公开场合）。',
    calcTitle: '按当前网络年化收益率估算：',
    calcDay: '每日约',
    calcMonth: '每月约',
    calcYear: '每年约',
    expTotalSupplyLbl: '总供应量 (Total)',
    expCircSupplyLbl: '流通量 (Circulating)',
    expBondedLbl: '全网质押率',
    expClaimVaultLbl: '2022 兑付基金',
    expSearchTitle: '搜索 PlanCoin 2.0 区块链',
    expQuickMyAddr: '我的地址',
    expQuickLastBlock: '最新区块',
    expSearchPlaceholder: '输入 plan1... 地址、64位交易哈希或区块高度...',
    expSearchBtn: '搜索',
    expShareBtn: '复制链接',
    expLatestTxsTitle: '全网最新交易',
    expClickHint: '点击任意记录查看完整凭证',
    expLoading: '正在链上查询...',
    expNotFound: '链上未找到相关记录。',
    expBadQuery: '请输入有效的 plan1... 地址、64位交易哈希或区块高度。',
    expTitleTx: '交易回执凭证',
    expTitleAddr: '地址详情',
    expTitleBlock: '区块详情',
    expStatusOk: '已上链确认',
    expStatusErr: '交易失败',
    expLblStatus: '状态',
    expLblHash: '交易哈希 (TX)',
    expLblHeight: '区块高度',
    expLblTime: '时间',
    expLblType: '类型',
    expLblAmount: '金额',
    expLblFee: '网络手续费',
    expLblMemo: '备注 (Memo)',
    expLblFrom: '发送方',
    expLblTo: '接收方 / 验证节点',
    expLblBal: '可用余额',
    expLblDel: '委托中',
    expLblRew: '待领收益',
    expLblAddrTxs: '该地址近期交易',
    expLblBlockTxs: '区块内交易列表',
    expNoTxsInBlock: '该区块暂无用户交易。',
    expNoTxsAddr: '该地址暂无交易记录。',
    expLinkCopied: '直达链接已复制！',
  },
};

const state = {
  lang: 'ru',
  view: 'wallet',
  address: null,
  signer: null,
  mode: null,
  balanceUplan: 0,
  delegatedUplan: 0,
  unbondingUplan: 0,
  pendingRewardUplan: 0,
  delegations: [],
  validators: [],
  blocks: [],
  recentTxs: [],
  pendingMnemonic: '',
  pendingAddr: '',
  activeMnemonic: '',
  reinvestNextAtMs: 0,
  reinvestCooldownMs: TIER1_REINVEST_COOLDOWN_MS,
  reinvestExempt: false,
  claimData: null,
  proposals: [],
  lastHeight: 0,
  hideBalances: (() => { try { return localStorage.getItem('plancoin2_hide_bal_v1') === '1'; } catch { return false; } })(),
  tier1AprPct: 13.9,
  totalSupplyUplan: 0,
  bondedUplan: 0,
  circulatingPlan: null,
  networkTxs: [],
  explorerShareUrl: '',
};

const $ = (id) => document.getElementById(id);
const t = (key) => (I18N[state.lang] && I18N[state.lang][key]) || I18N.ru[key] || key;

function shortAddr(addr) {
  if (!addr || addr.length < 18) return addr || '—';
  return `${addr.slice(0, 10)}...${addr.slice(-6)}`;
}

function fmtPlan(uplan, decimals = 2) {
  const val = Number(uplan || 0) / DECIMALS;
  const loc = state.lang === 'ru' ? 'ru-RU' : state.lang === 'zh' ? 'zh-CN' : 'en-US';
  return val.toLocaleString(loc, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

let toastTimer = null;
function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  try {
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover();
  } catch { /* fallback */ }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    try { if (el.matches(':popover-open')) el.hidePopover(); } catch { /* ignore */ }
    el.hidden = true;
  }, 3800);
}

async function copyText(str) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(str);
      return true;
    }
  } catch { /* fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

// --- AES-GCM Local Vault (HTTPS required for crypto.subtle) ---
function assertSubtle() {
  if (!window.crypto?.subtle) {
    throw new Error(t('toastNeedHttps'));
  }
}

async function deriveKey(pin, salt) {
  assertSubtle();
  const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}
async function encryptMnemonic(mnemonic, pin) {
  assertSubtle();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pin, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(mnemonic));
  const b64 = (a) => btoa(String.fromCharCode(...new Uint8Array(a)));
  return JSON.stringify({ salt: b64(salt), iv: b64(iv), ct: b64(ct) });
}
async function decryptMnemonic(packed, pin) {
  assertSubtle();
  const { salt, iv, ct } = JSON.parse(packed);
  const ub64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const key = await deriveKey(pin, ub64(salt));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(iv) }, key, ub64(ct));
  return new TextDecoder().decode(pt);
}

function parseAmountToUplan(raw) {
  const s = String(raw ?? '').trim().replace(',', '.');
  const num = Number(s);
  if (!Number.isFinite(num) || num <= 0) return null;
  const uplan = Math.round(num * DECIMALS);
  if (!Number.isSafeInteger(uplan) || uplan <= 0) return null;
  return uplan;
}

function switchView(viewName) {
  if (state.view === viewName) return;
  const apply = () => {
    state.view = viewName;
    for (const btn of document.querySelectorAll('.nav-tab')) {
      btn.classList.toggle('is-active', btn.dataset.view === viewName);
    }
    for (const panel of document.querySelectorAll('.view-panel')) {
      panel.hidden = panel.id !== `view-${viewName}`;
    }
  };
  const focusActivePanel = () => {
    const activePanel = $(`view-${viewName}`);
    if (activePanel) {
      activePanel.setAttribute('tabindex', '-1');
      activePanel.focus({ preventScroll: true });
    }
  };
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduced) {
    apply();
    focusActivePanel();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  const vt = document.startViewTransition(apply);
  vt.finished.finally(() => {
    focusActivePanel();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

function applyI18n() {
  document.documentElement.lang = state.lang;
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const k = el.getAttribute('data-i18n');
    if (k && I18N[state.lang]?.[k]) el.textContent = I18N[state.lang][k];
  }
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
    const k = el.getAttribute('data-i18n-placeholder');
    if (k && I18N[state.lang]?.[k]) el.setAttribute('placeholder', I18N[state.lang][k]);
  }
  for (const btn of document.querySelectorAll('.lang-btn')) {
    btn.classList.toggle('is-active', btn.dataset.lang === state.lang);
  }
  renderWalletChrome();
  renderEconomicsStrip();
  renderBlocksAndValidators();
  renderClaimView();
  renderGovProposals();
  renderTxFeed();
  renderNetworkTxs();
}

function formatCooldownShort(ms) {
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const hUnit = state.lang === 'ru' ? 'ч' : 'h';
  const mUnit = state.lang === 'ru' ? 'м' : 'm';
  if (hrs > 0) return `${hrs}${hUnit} ${String(mins).padStart(2, '0')}${mUnit}`;
  if (mins > 0) return `${mins}${mUnit}`;
  return state.lang === 'ru' ? '<1м' : '<1m';
}

function updateReinvestButtonState() {
  const btn = $('reinvestOneClickBtn');
  if (!btn) return;
  const lbl = btn.querySelector('[data-i18n="btnReinvest1Click"]');
  const remMs = (!state.address || state.reinvestExempt) ? 0 : Math.max(0, state.reinvestNextAtMs - Date.now());
  if (remMs > 0) {
    btn.classList.add('is-cooldown');
    btn.setAttribute('aria-disabled', 'true');
    btn.style.opacity = '0.68';
    if (lbl) lbl.textContent = `${t('btnReinvest1Click')} (${formatCooldownShort(remMs)})`;
  } else {
    btn.classList.remove('is-cooldown');
    btn.removeAttribute('aria-disabled');
    btn.style.opacity = '';
    if (lbl) lbl.textContent = t('btnReinvest1Click');
  }
}

function updateAutoClaimNote() {
  const note = $('stakeAutoClaimNote');
  const txt = $('stakeAutoClaimText');
  if (!note || !txt) return;
  if (state.pendingRewardUplan > 0) {
    txt.textContent = t('autoClaimNotice').replace('{amount}', fmtPlan(state.pendingRewardUplan, 6));
    note.hidden = false;
  } else {
    note.hidden = true;
    txt.textContent = '';
  }
}

function pulseBlockLaser() {
  const bar = $('blockLaserFill');
  if (!bar) return;
  bar.classList.remove('is-ticking');
  void bar.offsetWidth;
  bar.classList.add('is-ticking');
}

function flashEl(el) {
  if (!el) return;
  el.classList.remove('value-flash');
  void el.offsetWidth;
  el.classList.add('value-flash');
}

function updatePrivacyChrome() {
  const btn = $('togglePrivacyBtn');
  if (!btn) return;
  btn.classList.toggle('is-hidden', state.hideBalances);
  btn.setAttribute('aria-pressed', state.hideBalances ? 'true' : 'false');
  const openSvg = btn.querySelector('.eye-open');
  const closedSvg = btn.querySelector('.eye-closed');
  if (openSvg) openSvg.hidden = state.hideBalances;
  if (closedSvg) closedSvg.hidden = !state.hideBalances;
}

function updateStakeCalculator() {
  const inp = $('stakeAmount');
  if (!inp) return;
  const val = Number(String(inp.value || '').replace(',', '.'));
  const amt = Number.isFinite(val) && val > 0 ? val : 0;
  const apr = Number(state.tier1AprPct || 13.9) / 100;
  const year = amt * apr;
  const month = year / 12;
  const day = year / 365;
  const loc = state.lang === 'ru' ? 'ru-RU' : state.lang === 'zh' ? 'zh-CN' : 'en-US';
  const f = (n, d = 2) => `+${n.toLocaleString(loc, { minimumFractionDigits: d, maximumFractionDigits: d })} PLAN`;
  if ($('calcDayVal')) $('calcDayVal').textContent = f(day, day < 1 && day > 0 ? 4 : 2);
  if ($('calcMonthVal')) $('calcMonthVal').textContent = f(month, 2);
  if ($('calcYearVal')) $('calcYearVal').textContent = f(year, 2);
}

function renderWalletChrome() {
  const hasSaved = Boolean(localStorage.getItem(VAULT_STORAGE_KEY));
  const tempBanner = $('tempSessionBanner');
  updatePrivacyChrome();
  if (state.address) {
    $('headerWalletLabel').textContent = shortAddr(state.address);
    $('heroAddressText').textContent = shortAddr(state.address);
    $('copyAddressBtn').disabled = false;
    $('heroWalletMode').textContent = state.mode === 'keplr'
      ? t('walletKeplr')
      : state.mode === 'quick'
        ? t('walletQuickTemp')
        : t('walletPersonal');
    $('disconnectBtn').hidden = false;
    $('mainBalance').classList.remove('is-disconnected');
    $('mainBalance').innerHTML = state.hideBalances
      ? `•••••• <span class="ticker">PLAN</span>`
      : `${escapeHtml(fmtPlan(state.balanceUplan, 6))} <span class="ticker">PLAN</span>`;
    $('delegatedBalance').textContent = state.hideBalances ? '•••• PLAN' : `${fmtPlan(state.delegatedUplan, 2)} PLAN`;
    $('unbondingRow').hidden = state.unbondingUplan <= 0;
    $('unbondingBalance').textContent = state.hideBalances ? '•••• PLAN' : `${fmtPlan(state.unbondingUplan, 2)} PLAN`;
    $('pendingStakingRewards').textContent = state.hideBalances ? '•••• PLAN' : `+${fmtPlan(state.pendingRewardUplan, 6)} PLAN`;
    if (tempBanner) tempBanner.hidden = state.mode !== 'quick';
  } else {
    $('headerWalletLabel').textContent = hasSaved ? t('unlockShort') : t('connectWallet');
    $('heroAddressText').textContent = t('connectPrompt');
    $('copyAddressBtn').disabled = false;
    $('heroWalletMode').textContent = t('walletNotConnected');
    $('disconnectBtn').hidden = true;
    $('mainBalance').classList.add('is-disconnected');
    $('mainBalance').innerHTML = `— — <span class="ticker">PLAN</span>`;
    $('delegatedBalance').textContent = '— PLAN';
    $('unbondingRow').hidden = true;
    $('pendingStakingRewards').textContent = '— PLAN';
    if (tempBanner) tempBanner.hidden = true;
  }
  updateAutoClaimNote();
  updateReinvestButtonState();
  updateStakeCalculator();
  $('unlockSavedBtn').hidden = !hasSaved;
  if (state.lastHeight > 0) {
    $('heroLiveBlock').textContent = `${t('blockWord')} #${state.lastHeight.toLocaleString()} • 5 ${t('secWord')}`;
  } else {
    $('heroLiveBlock').textContent = `${t('blockWord')} #— • 5 ${t('secWord')}`;
  }
}

async function getSigningClient() {
  return SigningStargateClient.connectWithSigner(`${window.location.origin}/rpc`, state.signer, {
    registry: createPlanRegistry(),
    gasPrice: GasPrice.fromString(`0.025${DENOM}`),
  });
}

function pickValidatorAddress() {
  const sel = $('stakeValidatorSelect')?.value;
  if (sel) return sel;
  if (state.delegations.length > 0) return state.delegations[0].delegation?.validator_address;
  return state.validators[0]?.operatorAddress || '';
}

function pickActiveDelegatedValidator() {
  const sel = $('stakeValidatorSelect')?.value;
  if (sel && state.delegations.some((d) => d.delegation?.validator_address === sel && Number(d.balance?.amount || 0) > 0)) {
    return sel;
  }
  const active = state.delegations.find((d) => Number(d.balance?.amount || 0) > 0);
  return active?.delegation?.validator_address || state.validators[0]?.operatorAddress || '';
}

// --- Live Chain Polling ---
async function refreshOverview() {
  try {
    const r = await fetch('/api/overview');
    if (!r.ok) return;
    const data = await r.json();
    if (data.chainId) CHAIN_ID = data.chainId;
    state.blocks = data.blocks || [];
    state.validators = data.validators || [];
    const newH = Number(data.height || 0);
    if (newH > state.lastHeight) pulseBlockLaser();
    state.lastHeight = newH;

    $('netStatusText').textContent = `${CHAIN_ID} • 5.0s`;
    $('heroLiveBlock').textContent = `${t('blockWord')} #${state.lastHeight.toLocaleString()} • 5 ${t('secWord')}`;
    $('kpiHeight').textContent = `#${state.lastHeight.toLocaleString()}`;
    $('kpiBonded').textContent = `${fmtPlan(data.bondedUplan || data.totalSupplyUplan, 0)} PLAN`;
    $('kpiVals').textContent = `${data.activeValidators || 1} ${t('onlineWord')}`;
    if (data.tier1MonthlyPct != null) {
      state.tier1AprPct = Number(data.tier1AprPct || 13.9);
      $('tier1MonthlyVal').textContent = Number(data.tier1MonthlyPct).toFixed(2);
      $('tier1AprBadge').textContent = `${state.tier1AprPct.toFixed(1)}% APR`;
      updateStakeCalculator();
    }
    state.totalSupplyUplan = Number(data.totalSupplyUplan || 0);
    state.bondedUplan = Number(data.bondedUplan || 0);
    renderEconomicsStrip();
    renderBlocksAndValidators();
  } catch { /* silent */ }
}

function renderEconomicsStrip() {
  if ($('expTotalSupply') && state.totalSupplyUplan > 0) {
    $('expTotalSupply').textContent = `${fmtPlan(state.totalSupplyUplan, 0)} PLAN`;
  }
  if ($('expBondedPct') && state.totalSupplyUplan > 0) {
    const pct = (state.bondedUplan / state.totalSupplyUplan) * 100;
    $('expBondedPct').textContent = `${pct.toFixed(1)}% (${fmtPlan(state.bondedUplan, 0)})`;
  }
  const claimSt = state.claimData?.status;
  if ($('expClaimVault') && claimSt) {
    const totClaim = Number(claimSt.vault_staked_uplan || 0) + Number(claimSt.vault_liquid_uplan || 0);
    $('expClaimVault').textContent = `${fmtPlan(totClaim, 0)} PLAN`;
    if ($('expCircSupply') && state.totalSupplyUplan > 0) {
      const circ = Math.max(0, state.totalSupplyUplan - totClaim);
      $('expCircSupply').textContent = `${fmtPlan(circ, 0)} PLAN`;
    }
  } else if ($('expCircSupply') && state.circulatingPlan != null) {
    $('expCircSupply').textContent = `${Number(state.circulatingPlan).toLocaleString(state.lang === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: 0 })} PLAN`;
  }
}

function renderClaimView() {
  const claimRes = state.claimData;
  if (!claimRes?.status) return;
  $('claimVaultStaked').textContent = `${fmtPlan(claimRes.status.vault_staked_uplan, 0)} PLAN`;
  $('claimVaultLiquid').textContent = `${fmtPlan(claimRes.status.vault_liquid_uplan, 0)} PLAN`;
  $('claimTotalPaid').textContent = `${fmtPlan(claimRes.status.total_claimed_uplan, 0)} PLAN`;
  const al = claimRes.allocation;
  if (al?.allocation) {
    $('claimLegacyId').textContent = al.allocation.legacy_id || '2022';
    $('claimTotalUser').textContent = `${fmtPlan(al.allocation.total_allocated, 2)} PLAN`;
    $('claimVestedUser').textContent = `${fmtPlan(al.vested_now_uplan, 2)} PLAN`;
    $('claimOpUser').textContent = `${fmtPlan(al.allocation.operator_unlocked, 2)} PLAN`;
    $('claimClaimedUser').textContent = `${fmtPlan(al.allocation.claimed_amount, 2)} PLAN`;
    $('claimReadyUser').textContent = `${fmtPlan(al.claimable_now_uplan, 2)} PLAN`;
  } else {
    $('claimLegacyId').textContent = t('claimNotReg');
    $('claimTotalUser').textContent = '0.00 PLAN';
    $('claimVestedUser').textContent = '0.00 PLAN';
    $('claimOpUser').textContent = '0.00 PLAN';
    $('claimClaimedUser').textContent = '0.00 PLAN';
    $('claimReadyUser').textContent = '0.00 PLAN';
  }
}

async function refreshCustomModules() {
  const q = state.address ? `?address=${encodeURIComponent(state.address)}` : '';
  try {
    const [claimRes, govRes] = await Promise.all([
      fetch(`/api/claim${q}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/gov').then((r) => (r.ok ? r.json() : { proposals: [] })).catch(() => ({ proposals: [] })),
    ]);
    if (claimRes?.status) {
      state.claimData = claimRes;
      renderClaimView();
      renderEconomicsStrip();
    }
    state.proposals = govRes?.proposals || [];
    renderGovProposals();
  } catch { /* silent */ }
}

async function refreshAccountData() {
  if (!state.address) return;
  const addr = state.address;
  try {
    const [balRes, delRes, unbRes, rewRes, sentRes, recvRes, reinvRes] = await Promise.all([
      fetch(`/rest/cosmos/bank/v1beta1/balances/${addr}`).then((r) => r.json()).catch(() => ({ balances: [] })),
      fetch(`/rest/cosmos/staking/v1beta1/delegations/${addr}`).then((r) => r.json()).catch(() => ({ delegation_responses: [] })),
      fetch(`/rest/cosmos/staking/v1beta1/delegators/${addr}/unbonding_delegations`).then((r) => r.json()).catch(() => ({ unbonding_responses: [] })),
      fetch(`/rest/cosmos/distribution/v1beta1/delegators/${addr}/rewards`).then((r) => r.json()).catch(() => ({ total: [] })),
      fetch(`/rest/cosmos/tx/v1beta1/txs?query=${encodeURIComponent(`message.sender='${addr}'`)}&limit=12&order_by=ORDER_BY_DESC`).then((r) => r.json()).catch(() => ({ tx_responses: [] })),
      fetch(`/rest/cosmos/tx/v1beta1/txs?query=${encodeURIComponent(`transfer.recipient='${addr}'`)}&limit=12&order_by=ORDER_BY_DESC`).then((r) => r.json()).catch(() => ({ tx_responses: [] })),
      fetch(`/api/reinvest-status?address=${encodeURIComponent(addr)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (state.address !== addr) return;

    const prevBal = state.balanceUplan;
    const prevRew = state.pendingRewardUplan;
    const coin = (balRes.balances || []).find((b) => b.denom === DENOM);
    state.balanceUplan = Number(coin?.amount || 0);
    state.delegations = delRes.delegation_responses || [];
    state.delegatedUplan = state.delegations.reduce((s, d) => s + Number(d.balance?.amount || 0), 0);
    state.unbondingUplan = (unbRes.unbonding_responses || []).reduce(
      (s, u) => s + (u.entries || []).reduce((es, e) => es + Number(e.balance || 0), 0),
      0
    );
    const rCoin = (rewRes.total || []).find((c) => c.denom === DENOM);
    state.pendingRewardUplan = Math.floor(Number(rCoin?.amount || 0));
    if (state.balanceUplan > prevBal && prevBal > 0) flashEl($('mainBalance'));
    if (state.pendingRewardUplan > prevRew && prevRew > 0) flashEl($('pendingStakingRewards'));

    // Merge incoming + outgoing transactions without duplicates, newest height first
    const byHash = new Map();
    for (const tx of [...(sentRes.tx_responses || []), ...(recvRes.tx_responses || [])]) {
      if (tx?.txhash && !byHash.has(tx.txhash)) byHash.set(tx.txhash, tx);
    }
    state.recentTxs = Array.from(byHash.values())
      .sort((a, b) => Number(b.height || 0) - Number(a.height || 0))
      .slice(0, 15);

    // Sync Tier-1 12-hour manual reinvest cooldown (on-chain state + tx history + local mirror)
    const cooldownMs = Number(reinvRes?.cooldown_seconds || 43200) * 1000;
    state.reinvestCooldownMs = cooldownMs > 0 ? cooldownMs : TIER1_REINVEST_COOLDOWN_MS;
    state.reinvestExempt = Boolean(reinvRes?.is_exempt_operator);
    if (state.reinvestExempt) {
      state.reinvestNextAtMs = 0;
    } else {
      let nextMs = Number(reinvRes?.next_available_time || 0) * 1000;
      for (const tx of state.recentTxs) {
        if (Number(tx.code || 0) !== 0) continue;
        const msgs = tx.tx?.body?.messages || [];
        const isReinvTx =
          msgs.length >= 2 &&
          msgs.some((m) => String(m['@type'] || '').includes('MsgWithdrawDelegatorReward')) &&
          msgs.some((m) => String(m['@type'] || '').includes('MsgDelegate'));
        if (isReinvTx && tx.timestamp) {
          const ts = Date.parse(tx.timestamp);
          if (Number.isFinite(ts)) nextMs = Math.max(nextMs, ts + state.reinvestCooldownMs);
          break;
        }
      }
      try {
        const localTs = Number(localStorage.getItem(REINVEST_TS_PREFIX + addr) || 0);
        if (localTs > 0) nextMs = Math.max(nextMs, localTs + state.reinvestCooldownMs);
      } catch { /* ignore */ }
      state.reinvestNextAtMs = nextMs > Date.now() ? nextMs : 0;
    }

    renderWalletChrome();
    renderTxFeed();
  } catch { /* silent */ }
}

function describeTx(tx) {
  const msgs = tx.tx?.body?.messages || [];
  const ok = Number(tx.code || 0) === 0;
  if (!ok) return { label: t('msgTxFailed'), isIn: false, amountText: '' };

  if (msgs.length >= 2 && msgs.some((m) => String(m['@type'] || '').includes('MsgWithdrawDelegatorReward')) && msgs.some((m) => String(m['@type'] || '').includes('MsgDelegate'))) {
    const dm = msgs.find((m) => String(m['@type'] || '').includes('MsgDelegate'));
    const u = Number(dm?.amount?.amount || 0);
    return { label: t('msgTxReinvest'), isIn: true, amountText: u ? `+${fmtPlan(u, 4)}` : '' };
  }
  const m = msgs[0] || {};
  const type = String(m['@type'] || '');
  if (type.includes('MsgSend')) {
    const u = Number((m.amount || []).find((c) => c.denom === DENOM)?.amount || 0);
    if (m.to_address === state.address && m.from_address !== state.address) {
      return { label: t('msgTxIn'), isIn: true, amountText: u ? `+${fmtPlan(u, 2)}` : '' };
    }
    return { label: t('msgTxOut'), isIn: false, amountText: u ? `-${fmtPlan(u, 2)}` : '' };
  }
  if (type.includes('MsgDelegate')) {
    const u = Number(m.amount?.amount || 0);
    return { label: t('msgTxStake'), isIn: false, amountText: u ? `${fmtPlan(u, 2)}` : '' };
  }
  if (type.includes('MsgUndelegate')) {
    const u = Number(m.amount?.amount || 0);
    return { label: t('msgTxUnstake'), isIn: true, amountText: u ? `${fmtPlan(u, 2)}` : '' };
  }
  if (type.includes('MsgWithdrawDelegatorReward')) {
    return { label: t('msgTxReward'), isIn: true, amountText: '' };
  }
  if (type.includes('MsgVote')) {
    return { label: t('msgTxVote'), isIn: true, amountText: m.proposal_id ? `#${m.proposal_id}` : '' };
  }
  if (type.includes('MsgTransfer')) {
    const u = Number(m.token?.amount || 0);
    return { label: t('msgTxIbc'), isIn: false, amountText: u ? `${fmtPlan(u, 2)}` : '' };
  }
  if (type.includes('MsgClaimUnlocked')) {
    return { label: t('msgTxClaim'), isIn: true, amountText: '' };
  }
  return { label: type.split('.').pop() || 'Tx', isIn: ok, amountText: '' };
}

function renderTxFeed() {
  const host = $('txFeedList');
  if (!state.recentTxs.length) {
    host.innerHTML = `<div class="empty-state">${escapeHtml(t('emptyTxs'))}</div>`;
    return;
  }
  host.innerHTML = state.recentTxs.map((tx) => {
    const info = describeTx(tx);
    const fullHash = String(tx.txhash || '');
    const shortHash = escapeHtml(fullHash.slice(0, 20));
    const hStr = escapeHtml(String(tx.height || '0'));
    const amtHtml = info.amountText
      ? `<div class="row-amount ${info.isIn ? 'pos' : ''}">${state.hideBalances ? '••••' : escapeHtml(info.amountText)} PLAN</div>`
      : '';
    return `
      <div class="feed-row is-clickable" data-txhash="${escapeHtml(fullHash)}" role="button" tabindex="0">
        <span class="row-icon ${info.isIn ? 'in' : ''}">
          <svg class="icon-sm" viewBox="0 0 20 20" fill="none"><path d="${info.isIn ? 'M5 10.5L8.5 14L15 6.5' : 'M5 10H15M15 10L11 6M15 10L11 14'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <div class="row-main">
          <div class="row-title">${escapeHtml(info.label)}</div>
          <div class="row-sub">${shortHash}...</div>
        </div>
        ${amtHtml}
        <div class="row-meta">${escapeHtml(t('blockWord'))} #${hStr}</div>
      </div>`;
  }).join('');
}

function renderNetworkTxs() {
  const host = $('latestNetworkTxsList');
  if (!host) return;
  if (!state.networkTxs.length) {
    host.innerHTML = `<div class="empty-state">${escapeHtml(t('emptyTxs'))}</div>`;
    return;
  }
  host.innerHTML = state.networkTxs.map((tx) => {
    const info = describeTx(tx);
    const fullHash = String(tx.txhash || '');
    const shortHash = escapeHtml(fullHash.slice(0, 20));
    const hStr = escapeHtml(String(tx.height || '0'));
    const ts = tx.timestamp ? new Date(tx.timestamp).toLocaleTimeString() : '';
    const amtHtml = info.amountText
      ? `<div class="row-amount ${info.isIn ? 'pos' : ''}">${escapeHtml(info.amountText)} PLAN</div>`
      : '';
    return `
      <div class="feed-row is-clickable" data-txhash="${escapeHtml(fullHash)}" role="button" tabindex="0">
        <span class="row-icon ${info.isIn ? 'in' : ''}">
          <svg class="icon-sm" viewBox="0 0 20 20" fill="none"><path d="${info.isIn ? 'M5 10.5L8.5 14L15 6.5' : 'M5 10H15M15 10L11 6M15 10L11 14'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <div class="row-main">
          <div class="row-title">${escapeHtml(info.label)}</div>
          <div class="row-sub">${shortHash}... • ${escapeHtml(ts)}</div>
        </div>
        ${amtHtml}
        <div class="row-meta">${escapeHtml(t('blockWord'))} #${hStr}</div>
      </div>`;
  }).join('');
}

async function refreshNetworkTxs() {
  try {
    const r = await fetch(`/rest/cosmos/tx/v1beta1/txs?query=${encodeURIComponent('tx.height>=1')}&limit=10&order_by=ORDER_BY_DESC`);
    if (!r.ok) return;
    const d = await r.json();
    state.networkTxs = d.tx_responses || [];
    renderNetworkTxs();
  } catch { /* silent */ }
}

function buildTxDetailsHtml(tx) {
  const ok = Number(tx.code || 0) === 0;
  const info = describeTx(tx);
  const msgs = tx.tx?.body?.messages || [];
  const m0 = msgs[0] || {};
  const fromAddr = m0.from_address || m0.delegator_address || m0.sender || m0.voter || m0.claimer || '';
  const toAddr = m0.to_address || m0.validator_address || m0.receiver || '';
  const feeCoins = tx.tx?.auth_info?.fee?.amount || [];
  const feeUplan = Number((feeCoins.find((c) => c.denom === DENOM) || {}).amount || 0);
  const memo = tx.tx?.body?.memo || '—';
  const timeStr = tx.timestamp ? new Date(tx.timestamp).toLocaleString() : '—';
  const addrBtn = (a) => (BECH32_PLAN_RE.test(a)
    ? `<button type="button" class="addr-link" data-addr="${escapeHtml(a)}">${escapeHtml(a)}</button>`
    : `<code>${escapeHtml(a || '—')}</code>`);
  return `
    <div class="receipt-grid">
      <div class="receipt-item"><span>${escapeHtml(t('expLblStatus'))}</span><strong class="${ok ? 'receipt-badge-ok' : 'receipt-badge-err'}">${escapeHtml(ok ? t('expStatusOk') : t('expStatusErr'))} (code ${escapeHtml(String(tx.code || 0))})</strong></div>
      <div class="receipt-item"><span>${escapeHtml(t('expLblType'))}</span><strong>${escapeHtml(info.label)}</strong></div>
      <div class="receipt-item"><span>${escapeHtml(t('expLblHeight'))}</span><button type="button" class="addr-link" data-block-height="${escapeHtml(String(tx.height || '0'))}">#${escapeHtml(Number(tx.height || 0).toLocaleString())}</button></div>
      <div class="receipt-item"><span>${escapeHtml(t('expLblTime'))}</span><strong>${escapeHtml(timeStr)}</strong></div>
      <div class="receipt-item"><span>${escapeHtml(t('expLblAmount'))}</span><strong class="mono-num text-lime">${escapeHtml(info.amountText ? `${info.amountText} PLAN` : '—')}</strong></div>
      <div class="receipt-item"><span>${escapeHtml(t('expLblFee'))}</span><strong class="mono-num">${escapeHtml(fmtPlan(feeUplan, 6))} PLAN</strong></div>
      <div class="receipt-item"><span>${escapeHtml(t('expLblFrom'))}</span>${addrBtn(fromAddr)}</div>
      <div class="receipt-item"><span>${escapeHtml(t('expLblTo'))}</span>${addrBtn(toAddr)}</div>
      <div class="receipt-item"><span>${escapeHtml(t('expLblHash'))}</span><code>${escapeHtml(String(tx.txhash || ''))}</code></div>
      <div class="receipt-item"><span>${escapeHtml(t('expLblMemo'))}</span><strong>${escapeHtml(memo)}</strong></div>
    </div>`;
}

async function openExplorerQuery(rawQuery, pushUrl = true) {
  const q = String(rawQuery || '').trim();
  const card = $('explorerResultCard');
  const titleEl = $('explorerResultTitle');
  const bodyEl = $('explorerResultBody');
  if (!card || !titleEl || !bodyEl) return;

  switchView('explorer');
  if ($('explorerSearchInput')) $('explorerSearchInput').value = q;

  const isAddr = BECH32_PLAN_RE.test(q);
  const isHash = /^[0-9a-fA-F]{64}$/.test(q);
  const isBlock = /^\d+$/.test(q) && Number(q) >= 1;

  if (!isAddr && !isHash && !isBlock) {
    card.hidden = false;
    titleEl.textContent = t('expSearchTitle');
    bodyEl.innerHTML = `<div class="empty-state">${escapeHtml(t('expBadQuery'))}</div>`;
    state.explorerShareUrl = '';
    return;
  }

  card.hidden = false;
  titleEl.textContent = t('expLoading');
  bodyEl.innerHTML = `<div class="empty-state">${escapeHtml(t('expLoading'))}</div>`;

  const paramKey = isAddr ? 'addr' : isHash ? 'tx' : 'block';
  const normVal = isHash ? q.toUpperCase() : q;
  const shareUrl = `${window.location.origin}/?${paramKey}=${encodeURIComponent(normVal)}`;
  state.explorerShareUrl = shareUrl;
  if (pushUrl) {
    try { history.replaceState(null, '', `/?${paramKey}=${encodeURIComponent(normVal)}`); } catch { /* ignore */ }
  }

  try {
    if (isHash) {
      const r = await fetch(`/rest/cosmos/tx/v1beta1/txs/${encodeURIComponent(normVal)}`);
      const d = await r.json();
      const tx = d?.tx_response;
      if (!r.ok || !tx?.txhash) throw new Error(t('expNotFound'));
      titleEl.textContent = `${t('expTitleTx')} • ${normVal.slice(0, 14)}...`;
      bodyEl.innerHTML = buildTxDetailsHtml(tx);
    } else if (isAddr) {
      const [balRes, delRes, rewRes, sentRes, recvRes] = await Promise.all([
        fetch(`/rest/cosmos/bank/v1beta1/balances/${q}`).then((r) => r.json()).catch(() => ({ balances: [] })),
        fetch(`/rest/cosmos/staking/v1beta1/delegations/${q}`).then((r) => r.json()).catch(() => ({ delegation_responses: [] })),
        fetch(`/rest/cosmos/distribution/v1beta1/delegators/${q}/rewards`).then((r) => r.json()).catch(() => ({ total: [] })),
        fetch(`/rest/cosmos/tx/v1beta1/txs?query=${encodeURIComponent(`message.sender='${q}'`)}&limit=15&order_by=ORDER_BY_DESC`).then((r) => r.json()).catch(() => ({ tx_responses: [] })),
        fetch(`/rest/cosmos/tx/v1beta1/txs?query=${encodeURIComponent(`transfer.recipient='${q}'`)}&limit=15&order_by=ORDER_BY_DESC`).then((r) => r.json()).catch(() => ({ tx_responses: [] })),
      ]);
      const balU = Number(((balRes.balances || []).find((b) => b.denom === DENOM) || {}).amount || 0);
      const delU = (delRes.delegation_responses || []).reduce((s, x) => s + Number(x.balance?.amount || 0), 0);
      const rewU = Math.floor(Number(((rewRes.total || []).find((c) => c.denom === DENOM) || {}).amount || 0));
      const byHash = new Map();
      for (const tx of [...(sentRes.tx_responses || []), ...(recvRes.tx_responses || [])]) {
        if (tx?.txhash && !byHash.has(tx.txhash)) byHash.set(tx.txhash, tx);
      }
      const addrTxs = Array.from(byHash.values()).sort((a, b) => Number(b.height || 0) - Number(a.height || 0)).slice(0, 15);
      titleEl.textContent = `${t('expTitleAddr')} • ${shortAddr(q)}`;
      const txsHtml = addrTxs.length
        ? addrTxs.map((tx) => {
          const info = describeTx(tx);
          return `
            <div class="feed-row is-clickable" data-txhash="${escapeHtml(String(tx.txhash))}" role="button" tabindex="0">
              <div class="row-main">
                <div class="row-title">${escapeHtml(info.label)}</div>
                <div class="row-sub">${escapeHtml(String(tx.txhash).slice(0, 22))}...</div>
              </div>
              <div class="row-amount ${info.isIn ? 'pos' : ''}">${escapeHtml(info.amountText ? `${info.amountText} PLAN` : '')}</div>
              <div class="row-meta">#${escapeHtml(String(tx.height || '0'))}</div>
            </div>`;
        }).join('')
        : `<div class="empty-state">${escapeHtml(t('expNoTxsAddr'))}</div>`;
      bodyEl.innerHTML = `
        <div class="receipt-grid">
          <div class="receipt-item"><span>${escapeHtml(t('expTitleAddr'))}</span><code>${escapeHtml(q)}</code></div>
          <div class="receipt-item"><span>${escapeHtml(t('expLblBal'))}</span><strong class="mono-num text-lime">${escapeHtml(fmtPlan(balU, 6))} PLAN</strong></div>
          <div class="receipt-item"><span>${escapeHtml(t('expLblDel'))}</span><strong class="mono-num">${escapeHtml(fmtPlan(delU, 2))} PLAN</strong></div>
          <div class="receipt-item"><span>${escapeHtml(t('expLblRew'))}</span><strong class="mono-num text-cyan">+${escapeHtml(fmtPlan(rewU, 6))} PLAN</strong></div>
        </div>
        <div class="receipt-subhead">${escapeHtml(t('expLblAddrTxs'))} (${addrTxs.length})</div>
        <div class="feed-list">${txsHtml}</div>`;
    } else if (isBlock) {
      const [bRes, tRes] = await Promise.all([
        fetch(`/rest/cosmos/base/tendermint/v1beta1/blocks/${q}`).then((r) => (r.ok ? r.json() : null)),
        fetch(`/rest/cosmos/tx/v1beta1/txs?query=${encodeURIComponent(`tx.height=${q}`)}&limit=30`).then((r) => r.json()).catch(() => ({ tx_responses: [] })),
      ]);
      const hdr = bRes?.block?.header;
      if (!hdr) throw new Error(t('expNotFound'));
      const bTxs = tRes?.tx_responses || [];
      titleEl.textContent = `${t('expTitleBlock')} #${Number(hdr.height).toLocaleString()}`;
      const bTxsHtml = bTxs.length
        ? bTxs.map((tx) => {
          const info = describeTx(tx);
          return `
            <div class="feed-row is-clickable" data-txhash="${escapeHtml(String(tx.txhash))}" role="button" tabindex="0">
              <div class="row-main">
                <div class="row-title">${escapeHtml(info.label)}</div>
                <div class="row-sub">${escapeHtml(String(tx.txhash).slice(0, 24))}...</div>
              </div>
              <div class="row-amount pos">${escapeHtml(info.amountText ? `${info.amountText} PLAN` : '')}</div>
            </div>`;
        }).join('')
        : `<div class="empty-state">${escapeHtml(t('expNoTxsInBlock'))}</div>`;
      bodyEl.innerHTML = `
        <div class="receipt-grid">
          <div class="receipt-item"><span>${escapeHtml(t('expLblHeight'))}</span><strong class="mono-num text-lime">#${escapeHtml(Number(hdr.height).toLocaleString())}</strong></div>
          <div class="receipt-item"><span>${escapeHtml(t('expLblTime'))}</span><strong>${escapeHtml(new Date(hdr.time).toLocaleString())}</strong></div>
          <div class="receipt-item"><span>Block Hash</span><code>${escapeHtml(String(bRes?.block_id?.hash || '—'))}</code></div>
          <div class="receipt-item"><span>Chain ID</span><strong>${escapeHtml(String(hdr.chain_id || CHAIN_ID))}</strong></div>
        </div>
        <div class="receipt-subhead">${escapeHtml(t('expLblBlockTxs'))} (${bTxs.length})</div>
        <div class="feed-list">${bTxsHtml}</div>`;
    }
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    titleEl.textContent = t('expSearchTitle');
    bodyEl.innerHTML = `<div class="empty-state">${escapeHtml(err.message || t('expNotFound'))}</div>`;
  }
}

function renderBlocksAndValidators() {
  const bHost = $('blockFeedList');
  const vHost = $('validatorsExplorerList');
  const vSelect = $('stakeValidatorSelect');
  if (bHost) {
    bHost.innerHTML = state.blocks.map((b) => `
      <div class="feed-row is-clickable" data-block-height="${escapeHtml(String(b.height || 0))}" role="button" tabindex="0">
        <span class="row-icon"><svg class="icon-sm" viewBox="0 0 20 20" fill="none"><rect x="3.5" y="3.5" width="13" height="13" rx="3" stroke="currentColor" stroke-width="1.6"/></svg></span>
        <div class="row-main">
          <div class="row-title">${escapeHtml(t('blockWord'))} #${escapeHtml(Number(b.height || 0).toLocaleString())}</div>
          <div class="row-sub">${escapeHtml(String(b.hash || '').slice(0, 24))}...</div>
        </div>
        <div class="row-amount pos">${escapeHtml(String(b.numTxs || 0))} tx</div>
        <div class="row-meta">${escapeHtml(new Date(b.time).toLocaleTimeString())}</div>
      </div>`).join('') || `<div class="empty-state">${escapeHtml(t('waitingBlocks'))}</div>`;
  }
  const valHtml = state.validators.map((v) => `
    <div class="val-row">
      <div>
        <strong>${escapeHtml(v.moniker)}</strong>
        <div class="row-sub">${escapeHtml(shortAddr(v.operatorAddress))}</div>
      </div>
      <div class="mono-num text-lime">${escapeHtml(fmtPlan(v.tokens, 0))} PLAN</div>
    </div>`).join('') || `<div class="empty-state">${escapeHtml(t('noValidators'))}</div>`;
  if (vHost) vHost.innerHTML = valHtml;

  if (vSelect) {
    const prev = vSelect.value;
    vSelect.innerHTML = state.validators.map((v) =>
      `<option value="${escapeHtml(v.operatorAddress)}">${escapeHtml(v.moniker)} (${escapeHtml(fmtPlan(v.tokens, 0))} PLAN)</option>`
    ).join('');
    if (prev && state.validators.some((v) => v.operatorAddress === prev)) vSelect.value = prev;
  }
}

function renderGovProposals() {
  const host = $('govProposalsList');
  if (!state.proposals.length) {
    host.innerHTML = `<div class="empty-state">${escapeHtml(t('govEmpty'))}</div>`;
    return;
  }
  host.innerHTML = state.proposals.map((p) => `
    <div class="feed-row">
      <div class="row-main">
        <div class="row-title">#${escapeHtml(String(p.id || ''))} • ${escapeHtml(p.title || p.messages?.[0]?.['@type'] || 'Proposal')}</div>
        <div class="row-sub">${escapeHtml(String(p.status || ''))}</div>
      </div>
    </div>`).join('');
}

// --- Wallet Connections ---
async function activateMnemonic(mnemonic, mode = 'local') {
  const cleaned = mnemonic.trim().replace(/\s+/g, ' ');
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length !== 12 && words.length !== 24) {
    throw new Error(t('toastBadMnemonic'));
  }
  const wallet = await DirectSecp256k1HdWallet.fromMnemonic(cleaned, { prefix: PREFIX });
  const [account] = await wallet.getAccounts();
  state.signer = wallet;
  state.address = account.address;
  state.mode = mode;
  state.activeMnemonic = mode === 'quick' ? cleaned : '';
  state.reinvestNextAtMs = 0;
  state.reinvestExempt = false;
  try {
    sessionStorage.setItem(SESSION_MNEMONIC_KEY, cleaned);
    sessionStorage.setItem(SESSION_MODE_KEY, mode);
  } catch { /* private mode fallback */ }
  renderWalletChrome();
  await Promise.all([refreshAccountData(), refreshCustomModules()]);
}

function renderPendingMnemonic(mnemonic, addr) {
  state.pendingMnemonic = mnemonic;
  state.pendingAddr = addr;
  $('generatedMnemonicBox').innerHTML = mnemonic
    .split(' ')
    .map((wd, i) => `<div class="mnemonic-word"><span>${i + 1}.</span>${escapeHtml(wd)}</div>`)
    .join('');
  $('generatedAddrPreview').textContent = shortAddr(addr);
}

async function generatePendingWallet() {
  const w = await DirectSecp256k1HdWallet.generate(24, { prefix: PREFIX });
  const [acct] = await w.getAccounts();
  renderPendingMnemonic(w.mnemonic, acct.address);
}

async function connectKeplr() {
  if (!window.keplr) {
    const helper = $('keplrHelperCard');
    if (helper) {
      helper.hidden = false;
      helper.open = true;
    }
    showToast(t('toastInstallKeplr'));
    return;
  }
  const rpcOrigin = `${window.location.origin}/rpc`;
  const restOrigin = `${window.location.origin}/rest`;
  await window.keplr.experimentalSuggestChain({
    chainId: CHAIN_ID,
    chainName: 'PlanCoin 2.0 (PLAN)',
    rpc: rpcOrigin,
    rest: restOrigin,
    bip44: { coinType: 118 },
    bech32Config: {
      bech32PrefixAccAddr: PREFIX,
      bech32PrefixAccPub: `${PREFIX}pub`,
      bech32PrefixValAddr: `${PREFIX}valoper`,
      bech32PrefixValPub: `${PREFIX}valoperpub`,
      bech32PrefixConsAddr: `${PREFIX}valcons`,
      bech32PrefixConsPub: `${PREFIX}valconspub`,
    },
    currencies: [{ coinDenom: 'PLAN', coinMinimalDenom: DENOM, coinDecimals: 6 }],
    feeCurrencies: [{ coinDenom: 'PLAN', coinMinimalDenom: DENOM, coinDecimals: 6, gasPriceStep: { low: 0.005, average: 0.025, high: 0.05 } }],
    stakeCurrency: { coinDenom: 'PLAN', coinMinimalDenom: DENOM, coinDecimals: 6 },
  });
  await window.keplr.enable(CHAIN_ID);
  const signer = window.keplr.getOfflineSigner
    ? window.keplr.getOfflineSigner(CHAIN_ID)
    : await window.keplr.getOfflineSignerAuto(CHAIN_ID);
  const [account] = await signer.getAccounts();
  state.signer = signer;
  state.address = account.address;
  state.mode = 'keplr';
  state.activeMnemonic = '';
  state.reinvestNextAtMs = 0;
  state.reinvestExempt = false;
  try {
    sessionStorage.removeItem(SESSION_MNEMONIC_KEY);
    sessionStorage.setItem(SESSION_MODE_KEY, 'keplr');
  } catch { /* ignore */ }
  renderWalletChrome();
  await Promise.all([refreshAccountData(), refreshCustomModules()]);
  $('walletDialog').close();
  showToast(`${t('toastKeplrOk')} ${CHAIN_ID}`);
}

// --- Transactions ---
async function requestFaucet() {
  if (!state.address) return $('walletDialog').showModal();
  $('faucetBtn').disabled = true;
  showToast(t('toastFaucetReq'));
  try {
    const r = await fetch('/api/faucet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: state.address }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Faucet error');
    showToast(`${t('toastFaucetOk')} (${String(d.txhash || '').slice(0, 10)}...)`);
    setTimeout(async () => {
      await refreshAccountData();
      if ($('autoMineToggle').checked && state.delegatedUplan === 0 && state.balanceUplan > 10_000_000) {
        $('stakeAmount').value = '50';
        $('stakingDialog').showModal();
      }
    }, 5500);
    setTimeout(refreshAccountData, 9500);
  } catch (e) {
    showToast(e.message);
  } finally {
    $('faucetBtn').disabled = false;
  }
}

async function handleClaimRewards() {
  if (!state.signer || !state.address) return $('walletDialog').showModal();
  const valAddr = pickActiveDelegatedValidator();
  if (!valAddr) return showToast(t('toastNoVal'));
  if (state.pendingRewardUplan < 1000) return showToast(t('toastMinReward'));
  if (state.balanceUplan < 4000) return showToast(t('toastNeedFee'));
  $('claimRewardsBtn').disabled = true;
  try {
    const client = await getSigningClient();
    const res = await client.withdrawRewards(
      state.address,
      valAddr,
      { amount: [{ denom: DENOM, amount: '4000' }], gas: '240000' },
      'PlanCoin 2.0 Claim Rewards'
    );
    if (res.code !== 0) throw new Error(res.rawLog);
    showToast(`${t('toastRewardOk')} #${res.height}!`);
    await refreshAccountData();
  } catch (e) {
    showToast(e.message);
  } finally {
    $('claimRewardsBtn').disabled = false;
  }
}

async function handleReinvestOneClick() {
  if (!state.signer || !state.address) return $('walletDialog').showModal();
  if (!state.reinvestExempt && state.reinvestNextAtMs > Date.now()) {
    const rem = formatCooldownShort(state.reinvestNextAtMs - Date.now());
    return showToast(`${t('toastReinvestCooldown')} ${rem}`);
  }
  const valAddr = pickActiveDelegatedValidator();
  if (!valAddr) return showToast(t('toastNoVal'));
  if (state.pendingRewardUplan < 1000) return showToast(t('toastMinReward'));
  if (state.balanceUplan < 5000) return showToast(t('toastNeedFee'));
  $('reinvestOneClickBtn').disabled = true;
  try {
    const client = await getSigningClient();
    const msgs = [
      {
        typeUrl: '/cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward',
        value: { delegatorAddress: state.address, validatorAddress: valAddr },
      },
      {
        typeUrl: '/cosmos.staking.v1beta1.MsgDelegate',
        value: {
          delegatorAddress: state.address,
          validatorAddress: valAddr,
          amount: { denom: DENOM, amount: String(state.pendingRewardUplan) },
        },
      },
    ];
    const fee = { amount: [{ denom: DENOM, amount: '5000' }], gas: '320000' };
    const res = await client.signAndBroadcast(state.address, msgs, fee, 'PlanCoin 2.0 1-Click Compound');
    if (res.code !== 0) throw new Error(res.rawLog);
    if (!state.reinvestExempt) {
      const nowMs = Date.now();
      state.reinvestNextAtMs = nowMs + state.reinvestCooldownMs;
      try { localStorage.setItem(REINVEST_TS_PREFIX + state.address, String(nowMs)); } catch { /* ignore */ }
    }
    updateReinvestButtonState();
    showToast(`${t('toastReinvestOk')} #${res.height}!`);
    await refreshAccountData();
  } catch (e) {
    showToast(e.message);
  } finally {
    $('reinvestOneClickBtn').disabled = false;
    updateReinvestButtonState();
  }
}

async function handleClaim2022() {
  const box = $('claimTxResult');
  box.hidden = true;
  if (!state.signer || !state.address) return $('walletDialog').showModal();
  if (state.balanceUplan < 4000) {
    box.className = 'tx-result err';
    box.textContent = t('toastNeedFee');
    box.hidden = false;
    return;
  }
  $('claimUnlockedBtn').disabled = true;
  try {
    const client = await getSigningClient();
    const msg = { typeUrl: '/plan.claim.v1.MsgClaimUnlocked', value: { claimer: state.address } };
    const res = await client.signAndBroadcast(state.address, [msg], { amount: [{ denom: DENOM, amount: '4000' }], gas: '250000' }, '2022 Claim Vault Payout');
    if (res.code !== 0) throw new Error(res.rawLog);
    box.className = 'tx-result ok';
    box.textContent = `${t('toastClaimOk')} #${res.height}! TX: ${res.transactionHash}`;
    box.hidden = false;
    await Promise.all([refreshAccountData(), refreshCustomModules()]);
  } catch (err) {
    box.className = 'tx-result err';
    box.textContent = err.message;
    box.hidden = false;
  } finally {
    $('claimUnlockedBtn').disabled = false;
  }
}

async function handleGovVote(e) {
  e.preventDefault();
  const box = $('govVoteResult');
  box.hidden = true;
  if (!state.signer || !state.address) return $('walletDialog').showModal();
  const proposalIdNum = Number($('govPropIdInput').value);
  if (!Number.isInteger(proposalIdNum) || proposalIdNum < 1) {
    box.className = 'tx-result err';
    box.textContent = t('toastBadPropId');
    box.hidden = false;
    return;
  }
  if (state.balanceUplan < 4000) {
    box.className = 'tx-result err';
    box.textContent = t('toastNeedFee');
    box.hidden = false;
    return;
  }
  const option = Number($('govOptionSelect').value);
  $('govVoteSubmitBtn').disabled = true;
  try {
    const client = await getSigningClient();
    const msg = {
      typeUrl: '/cosmos.gov.v1.MsgVote',
      value: { proposalId: BigInt(proposalIdNum), voter: state.address, option, metadata: '' },
    };
    const res = await client.signAndBroadcast(state.address, [msg], { amount: [{ denom: DENOM, amount: '4000' }], gas: '220000' }, 'PlanCoin 2.0 Governance Vote');
    if (res.code !== 0) throw new Error(res.rawLog);
    box.className = 'tx-result ok';
    box.textContent = `${t('toastVoteOk')} #${res.height}! TX: ${res.transactionHash}`;
    box.hidden = false;
  } catch (err) {
    box.className = 'tx-result err';
    box.textContent = err.message;
    box.hidden = false;
  } finally {
    $('govVoteSubmitBtn').disabled = false;
  }
}

async function handleIbcTransfer(e) {
  e.preventDefault();
  const box = $('ibcStatusBox');
  box.hidden = true;
  if (!state.signer || !state.address) return $('walletDialog').showModal();
  const channel = $('ibcChannelInput').value.trim();
  const receiver = $('ibcOsmoRecipient').value.trim();
  const amt = parseAmountToUplan($('ibcAmountInput').value);
  if (!BECH32_OSMO_RE.test(receiver)) {
    box.className = 'tx-result err';
    box.textContent = t('toastBadOsmoAddr');
    box.hidden = false;
    return;
  }
  if (!amt) {
    box.className = 'tx-result err';
    box.textContent = t('toastBadAmount');
    box.hidden = false;
    return;
  }
  if (amt + 5000 > state.balanceUplan) {
    box.className = 'tx-result err';
    box.textContent = t('toastLowBal');
    box.hidden = false;
    return;
  }
  $('ibcSubmitBtn').disabled = true;
  try {
    const client = await getSigningClient();
    // CosmJS sendIbcTokens takes timeout in SECONDS (it multiplies by 1e9 internally!)
    const timeoutSeconds = Math.floor(Date.now() / 1000) + 15 * 60;
    const res = await client.sendIbcTokens(
      state.address,
      receiver,
      { denom: DENOM, amount: String(amt) },
      'transfer',
      channel,
      undefined,
      timeoutSeconds,
      { amount: [{ denom: DENOM, amount: '5000' }], gas: '280000' },
      'PlanCoin 2.0 -> Osmosis DEX'
    );
    if (res.code !== 0) throw new Error(res.rawLog);
    box.className = 'tx-result ok';
    box.textContent = `${t('toastIbcOk')} #${res.height}! TX: ${res.transactionHash}`;
    box.hidden = false;
    await refreshAccountData();
  } catch (err) {
    box.className = 'tx-result err';
    box.textContent = err.message;
    box.hidden = false;
  } finally {
    $('ibcSubmitBtn').disabled = false;
  }
}

async function handleSendSubmit(e) {
  e.preventDefault();
  const box = $('sendStatusBox');
  box.hidden = true;
  if (!state.signer || !state.address) return $('walletDialog').showModal();
  const recipient = $('sendRecipient').value.trim();
  const amt = parseAmountToUplan($('sendAmount').value);
  const memo = $('sendMemo').value.trim();
  if (!BECH32_PLAN_RE.test(recipient)) {
    box.className = 'tx-result err';
    box.textContent = t('toastBadPlanAddr');
    box.hidden = false;
    return;
  }
  if (!amt) {
    box.className = 'tx-result err';
    box.textContent = t('toastBadAmount');
    box.hidden = false;
    return;
  }
  if (amt + 2000 > state.balanceUplan) {
    box.className = 'tx-result err';
    box.textContent = t('toastLowBal');
    box.hidden = false;
    return;
  }
  $('sendSubmitBtn').disabled = true;
  try {
    const client = await getSigningClient();
    const res = await client.sendTokens(
      state.address,
      recipient,
      [{ denom: DENOM, amount: String(amt) }],
      { amount: [{ denom: DENOM, amount: '2000' }], gas: '200000' },
      memo
    );
    if (res.code !== 0) throw new Error(res.rawLog);
    box.className = 'tx-result ok';
    box.textContent = `${t('toastSentOk')} #${res.height}! TX: ${res.transactionHash}`;
    box.hidden = false;
    $('sendAmount').value = '';
    await refreshAccountData();
  } catch (err) {
    box.className = 'tx-result err';
    box.textContent = err.message;
    box.hidden = false;
  } finally {
    $('sendSubmitBtn').disabled = false;
  }
}

async function handleStakeSubmit(e) {
  e.preventDefault();
  const box = $('stakeStatusBox');
  box.hidden = true;
  if (!state.signer || !state.address) return $('walletDialog').showModal();
  const valAddr = pickValidatorAddress();
  if (!valAddr) return showToast(t('toastNoVal'));
  let amt = parseAmountToUplan($('stakeAmount').value);
  if (!amt) {
    box.className = 'tx-result err';
    box.textContent = t('toastBadAmount');
    box.hidden = false;
    return;
  }
  if (amt + 4000 > state.balanceUplan) {
    box.className = 'tx-result err';
    box.textContent = t('toastLowBal');
    box.hidden = false;
    return;
  }
  if (state.balanceUplan - amt < STAKE_GAS_RESERVE_UPLAN && state.balanceUplan > STAKE_GAS_RESERVE_UPLAN + 1000000) {
    amt = state.balanceUplan - STAKE_GAS_RESERVE_UPLAN;
    $('stakeAmount').value = (amt / DECIMALS).toFixed(6);
    showToast(t('toastGasReserved'));
  }
  $('stakeSubmitBtn').disabled = true;
  const prevRewardsUplan = state.pendingRewardUplan;
  try {
    const client = await getSigningClient();
    const res = await client.delegateTokens(
      state.address,
      valAddr,
      { denom: DENOM, amount: String(amt) },
      { amount: [{ denom: DENOM, amount: '4000' }], gas: '260000' },
      'PlanCoin 2.0 Tier-1 Testnet Delegation'
    );
    if (res.code !== 0) throw new Error(res.rawLog);
    let okMsg = `${t('toastStakeOk')} #${res.height}!`;
    if (prevRewardsUplan > 0) {
      const autoNote = t('stakeOkWithAutoClaim').replace('{amount}', fmtPlan(prevRewardsUplan, 6));
      okMsg += ` ${autoNote}`;
      showToast(autoNote);
    }
    box.className = 'tx-result ok';
    box.textContent = okMsg;
    box.hidden = false;
    await refreshAccountData();
  } catch (err) {
    box.className = 'tx-result err';
    box.textContent = err.message;
    box.hidden = false;
  } finally {
    $('stakeSubmitBtn').disabled = false;
  }
}

async function handleUnstakeSubmit(e) {
  e.preventDefault();
  const box = $('unstakeStatusBox');
  box.hidden = true;
  if (!state.signer || !state.address) return $('walletDialog').showModal();
  const valAddr = pickActiveDelegatedValidator();
  if (!valAddr) return showToast(t('toastNoVal'));
  const amt = parseAmountToUplan($('unstakeAmount').value);
  if (!amt) {
    box.className = 'tx-result err';
    box.textContent = t('toastBadAmount');
    box.hidden = false;
    return;
  }
  if (amt > state.delegatedUplan) {
    box.className = 'tx-result err';
    box.textContent = t('toastLowStake');
    box.hidden = false;
    return;
  }
  if (state.balanceUplan < 4000) {
    box.className = 'tx-result err';
    box.textContent = t('toastNeedFee');
    box.hidden = false;
    return;
  }
  $('unstakeSubmitBtn').disabled = true;
  try {
    const client = await getSigningClient();
    const res = await client.undelegateTokens(
      state.address,
      valAddr,
      { denom: DENOM, amount: String(amt) },
      { amount: [{ denom: DENOM, amount: '4000' }], gas: '280000' },
      'PlanCoin 2.0 Unbond (21d)'
    );
    if (res.code !== 0) throw new Error(res.rawLog);
    box.className = 'tx-result ok';
    box.textContent = `${t('toastUnstakeOk')} #${res.height}!`;
    box.hidden = false;
    await refreshAccountData();
  } catch (err) {
    box.className = 'tx-result err';
    box.textContent = err.message;
    box.hidden = false;
  } finally {
    $('unstakeSubmitBtn').disabled = false;
  }
}

function resetDisconnectedState() {
  state.address = null;
  state.signer = null;
  state.mode = null;
  state.activeMnemonic = '';
  try {
    sessionStorage.removeItem(SESSION_MNEMONIC_KEY);
    sessionStorage.removeItem(SESSION_MODE_KEY);
  } catch { /* ignore */ }
  state.balanceUplan = 0;
  state.delegatedUplan = 0;
  state.unbondingUplan = 0;
  state.pendingRewardUplan = 0;
  state.delegations = [];
  state.recentTxs = [];
  state.reinvestNextAtMs = 0;
  state.reinvestExempt = false;
  if (state.claimData) state.claimData = { status: state.claimData.status, allocation: null };
  for (const id of ['sendStatusBox', 'stakeStatusBox', 'unstakeStatusBox', 'claimTxResult', 'govVoteResult', 'ibcStatusBox']) {
    const el = $(id);
    if (el) { el.hidden = true; el.textContent = ''; }
  }
  renderWalletChrome();
  renderTxFeed();
  renderClaimView();
}

function bindEvents() {
  for (const btn of document.querySelectorAll('[data-close-dialog]')) {
    btn.addEventListener('click', () => btn.closest('dialog')?.close());
  }
  // Backdrop click close for full iOS Safari compatibility
  for (const dlg of document.querySelectorAll('dialog.crystal-dialog')) {
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  }
  for (const tab of document.querySelectorAll('.nav-tab')) {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  }
  for (const j of document.querySelectorAll('[data-jump-view]')) {
    j.addEventListener('click', () => switchView(j.dataset.jumpView));
  }
  $('brandHomeLink').addEventListener('click', (e) => { e.preventDefault(); switchView('wallet'); });

  for (const lb of document.querySelectorAll('.lang-btn')) {
    lb.addEventListener('click', () => { state.lang = lb.dataset.lang; applyI18n(); });
  }

  for (const tBtn of document.querySelectorAll('.dtab[data-wtab]')) {
    tBtn.addEventListener('click', async () => {
      document.querySelectorAll('.dtab[data-wtab]').forEach((x) => x.classList.remove('is-active'));
      tBtn.classList.add('is-active');
      for (const p of document.querySelectorAll('.dtab-panel[data-wpanel]')) {
        p.hidden = p.dataset.wpanel !== tBtn.dataset.wtab;
      }
      if (tBtn.dataset.wtab === 'create' && !state.pendingMnemonic) {
        await generatePendingWallet();
      }
    });
  }

  for (const sBtn of document.querySelectorAll('.dtab[data-stab]')) {
    sBtn.addEventListener('click', () => selectStakingTab(sBtn.dataset.stab));
  }

function selectStakingTab(tabName = 'delegate') {
  document.querySelectorAll('.dtab[data-stab]').forEach((x) => {
    x.classList.toggle('is-active', x.dataset.stab === tabName);
  });
  for (const p of document.querySelectorAll('[data-spanel]')) {
    p.hidden = p.dataset.spanel !== tabName;
  }
}

function syncKeplrUiState() {
  const hasKeplr = Boolean(window.keplr);
  const stack = $('walletDoorStack');
  const keplrBtn = $('connectKeplrBtn');
  const quickRow = $('quickWalletRow');
  const quickBtn = $('quickCreateWalletBtn');
  const helper = $('keplrHelperCard');
  const desc = $('keplrDialogDesc');
  if (!stack || !keplrBtn || !quickRow || !quickBtn) return;

  if (hasKeplr) {
    stack.prepend(keplrBtn);
    keplrBtn.classList.add('btn-primary-lime');
    keplrBtn.classList.remove('btn-ghost');
    quickBtn.classList.add('btn-secondary-blue');
    quickBtn.classList.remove('btn-primary-lime');
    if (helper) helper.hidden = true;
    if (desc) desc.textContent = t('keplrDesc');
  } else {
    stack.prepend(quickRow);
    quickBtn.classList.add('btn-primary-lime');
    quickBtn.classList.remove('btn-secondary-blue');
    keplrBtn.classList.add('btn-ghost');
    keplrBtn.classList.remove('btn-primary-lime');
    if (helper) helper.hidden = false;
    if (desc) desc.textContent = t('keplrDescNoExt');
  }
}

function openWalletDialogOnTab(tabName = 'keplr') {
  document.querySelectorAll('.dtab[data-wtab]').forEach((x) => {
    x.classList.toggle('is-active', x.dataset.wtab === tabName);
  });
  for (const p of document.querySelectorAll('.dtab-panel[data-wpanel]')) {
    p.hidden = p.dataset.wpanel !== tabName;
  }
  syncKeplrUiState();
  $('unlockPinRow').hidden = true;
  $('walletDialog').showModal();
}

  $('openWalletModalBtn').addEventListener('click', () => {
    openWalletDialogOnTab('keplr');
  });
  $('openHelpBtn').addEventListener('click', () => {
    hideSmartTooltip();
    $('helpDialog').showModal();
  });
  $('connectKeplrBtn').addEventListener('click', () => connectKeplr().catch((e) => showToast(e.message)));
  $('openHelpFromKeplrBtn')?.addEventListener('click', () => {
    $('walletDialog').close();
    $('helpDialog').showModal();
    $('helpKeplrSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('quickCreateWalletBtn').addEventListener('click', async () => {
    try {
      await generatePendingWallet();
      $('walletDialog').close();
      await activateMnemonic(state.pendingMnemonic, 'quick');
      showToast(t('toastQuickCreated'));
    } catch (e) {
      showToast(e.message);
    }
  });
  $('saveTempWalletBtn')?.addEventListener('click', () => {
    if (state.activeMnemonic && state.address) {
      renderPendingMnemonic(state.activeMnemonic, state.address);
    }
    openWalletDialogOnTab('create');
    $('createPinInput')?.focus();
  });
  $('regenMnemonicBtn').addEventListener('click', () => generatePendingWallet().catch((e) => showToast(e.message)));
  $('copyMnemonicBtn').addEventListener('click', async () => {
    if (!state.pendingMnemonic) return;
    const ok = await copyText(state.pendingMnemonic);
    showToast(ok ? `${t('toastCopied')} (24)` : t('toastCopyErr'));
  });
  $('saveGeneratedBtn').addEventListener('click', async () => {
    try {
      const pin = $('createPinInput').value.trim();
      if (pin.length < 4) return showToast(t('toastPinMin'));
      if (!state.pendingMnemonic) await generatePendingWallet();
      localStorage.setItem(VAULT_STORAGE_KEY, await encryptMnemonic(state.pendingMnemonic, pin));
      await activateMnemonic(state.pendingMnemonic, 'local');
      $('walletDialog').close();
      showToast(t('toastSavedPermanent'));
    } catch (e) {
      showToast(e.message);
    }
  });
  $('doImportBtn').addEventListener('click', async () => {
    try {
      const m = $('importMnemonicInput').value.trim();
      const pin = $('importPinInput').value.trim();
      if (pin.length >= 4) {
        localStorage.setItem(VAULT_STORAGE_KEY, await encryptMnemonic(m, pin));
        await activateMnemonic(m, 'local');
        showToast(t('toastSavedPermanent'));
      } else {
        await activateMnemonic(m, 'quick');
      }
      $('walletDialog').close();
    } catch (e) {
      showToast(e.message || t('toastBadMnemonic'));
    }
  });
  $('unlockSavedBtn').addEventListener('click', () => { $('unlockPinRow').hidden = false; $('unlockPinInput').focus(); });
  $('confirmUnlockBtn').addEventListener('click', async () => {
    try {
      const packed = localStorage.getItem(VAULT_STORAGE_KEY);
      if (!packed) return;
      const m = await decryptMnemonic(packed, $('unlockPinInput').value.trim());
      await activateMnemonic(m, 'local');
      $('walletDialog').close();
    } catch (e) {
      showToast(e.message === t('toastNeedHttps') ? e.message : t('toastBadPin'));
    }
  });
  $('disconnectBtn').addEventListener('click', () => {
    resetDisconnectedState();
    $('walletDialog').close();
  });

  $('openReceiveBtn').addEventListener('click', async () => {
    if (!state.address) return $('walletDialog').showModal();
    $('receiveFullAddr').textContent = state.address;
    await QRCode.toCanvas($('receiveQrCanvas'), state.address, { width: 220, margin: 2 });
    $('receiveDialog').showModal();
  });
  const copyAddr = async () => {
    if (!state.address) {
      openWalletDialogOnTab('keplr');
      return;
    }
    const ok = await copyText(state.address);
    showToast(ok ? `${t('toastCopied')}: ${shortAddr(state.address)}` : t('toastCopyErr'));
  };
  $('copyAddressBtn').addEventListener('click', copyAddr);
  $('copyReceiveAddrBtn').addEventListener('click', copyAddr);

  $('focusSendBtn').addEventListener('click', () => { $('section-send').scrollIntoView({ behavior: 'smooth' }); $('sendRecipient').focus(); });
  $('faucetBtn').addEventListener('click', requestFaucet);
  $('openStakingBtn').addEventListener('click', () => {
    if (!state.address) return $('walletDialog').showModal();
    selectStakingTab('delegate');
    updateAutoClaimNote();
    $('stakingDialog').showModal();
  });
  $('reinvestOneClickBtn').addEventListener('click', handleReinvestOneClick);
  $('claimRewardsBtn').addEventListener('click', handleClaimRewards);
  $('maxAmountBtn').addEventListener('click', () => {
    $('sendAmount').value = (Math.max(0, state.balanceUplan - 2000) / DECIMALS).toFixed(6);
  });
  $('maxStakeBtn').addEventListener('click', () => {
    $('stakeAmount').value = (Math.max(0, state.balanceUplan - STAKE_GAS_RESERVE_UPLAN) / DECIMALS).toFixed(6);
    updateStakeCalculator();
  });
  $('stakeAmount')?.addEventListener('input', updateStakeCalculator);
  $('togglePrivacyBtn')?.addEventListener('click', () => {
    state.hideBalances = !state.hideBalances;
    try { localStorage.setItem('plancoin2_hide_bal_v1', state.hideBalances ? '1' : '0'); } catch { /* ignore */ }
    renderWalletChrome();
    renderTxFeed();
  });
  $('explorerSearchForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    openExplorerQuery($('explorerSearchInput')?.value || '', true);
  });
  $('expSearchMyAddrBtn')?.addEventListener('click', () => {
    if (!state.address) return $('walletDialog').showModal();
    openExplorerQuery(state.address, true);
  });
  $('expSearchLastBlockBtn')?.addEventListener('click', () => {
    if (state.lastHeight > 0) openExplorerQuery(String(state.lastHeight), true);
  });
  $('explorerCloseResultBtn')?.addEventListener('click', () => {
    if ($('explorerResultCard')) $('explorerResultCard').hidden = true;
    state.explorerShareUrl = '';
    try { history.replaceState(null, '', '/'); } catch { /* ignore */ }
  });
  $('explorerShareBtn')?.addEventListener('click', async () => {
    if (!state.explorerShareUrl) return;
    const ok = await copyText(state.explorerShareUrl);
    showToast(ok ? t('expLinkCopied') : t('toastCopyErr'));
  });
  document.addEventListener('click', (e) => {
    const txEl = e.target.closest?.('[data-txhash]');
    if (txEl) return openExplorerQuery(txEl.getAttribute('data-txhash'), true);
    const addrEl = e.target.closest?.('[data-addr]');
    if (addrEl) return openExplorerQuery(addrEl.getAttribute('data-addr'), true);
    const blkEl = e.target.closest?.('[data-block-height]');
    if (blkEl) return openExplorerQuery(blkEl.getAttribute('data-block-height'), true);
  });
  $('maxUnstakeBtn').addEventListener('click', () => {
    $('unstakeAmount').value = (Math.max(0, state.delegatedUplan) / DECIMALS).toFixed(6);
  });
  for (const btn of document.querySelectorAll('[data-send-pct]')) {
    btn.addEventListener('click', () => {
      const pct = Number(btn.dataset.sendPct || 1);
      const avail = Math.max(0, state.balanceUplan - 2000);
      $('sendAmount').value = (Math.floor(avail * pct) / DECIMALS).toFixed(6);
    });
  }
  for (const btn of document.querySelectorAll('[data-stake-pct]')) {
    btn.addEventListener('click', () => {
      const pct = Number(btn.dataset.stakePct || 1);
      const avail = Math.max(0, state.balanceUplan - STAKE_GAS_RESERVE_UPLAN);
      $('stakeAmount').value = (Math.floor(avail * pct) / DECIMALS).toFixed(6);
      updateStakeCalculator();
    });
  }
  for (const btn of document.querySelectorAll('[data-unstake-pct]')) {
    btn.addEventListener('click', () => {
      const pct = Number(btn.dataset.unstakePct || 1);
      $('unstakeAmount').value = (Math.floor(Math.max(0, state.delegatedUplan) * pct) / DECIMALS).toFixed(6);
    });
  }

  $('scanQrBtn')?.addEventListener('click', () => openQrScanner());
  $('qrUploadImgBtn')?.addEventListener('click', () => $('qrFileInput')?.click());
  $('qrFileInput')?.addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (f) decodeQrImageFile(f);
    e.target.value = '';
  });
  $('qrScanDialog')?.addEventListener('close', stopQrScanner);

  $('sendForm').addEventListener('submit', handleSendSubmit);
  $('stakeForm').addEventListener('submit', handleStakeSubmit);
  $('unstakeForm').addEventListener('submit', handleUnstakeSubmit);
  $('claimUnlockedBtn').addEventListener('click', handleClaim2022);
  $('govVoteForm').addEventListener('submit', handleGovVote);
  $('ibcTransferForm').addEventListener('submit', handleIbcTransfer);
}

// --- Smart Hover / Tap Tooltips (Top-Layer Popover safe over <dialog>) ---
let activeTipTarget = null;
let activeTipShownAt = 0;
function hideSmartTooltip() {
  const tip = $('smartTooltip');
  if (!tip) return;
  activeTipTarget = null;
  try {
    if (tip.matches(':popover-open')) tip.hidePopover();
  } catch { /* fallback */ }
  tip.hidden = true;
}

function showSmartTooltip(target) {
  const tip = $('smartTooltip');
  if (!tip || !target) return;
  const key = target.getAttribute('data-tip-i18n');
  if (!key) return;
  const txt = t(key);
  if (!txt) return;

  activeTipTarget = target;
  activeTipShownAt = Date.now();
  tip.textContent = txt;
  tip.hidden = false;
  try {
    if (!tip.matches(':popover-open')) tip.showPopover();
  } catch { /* fallback */ }

  const r = target.getBoundingClientRect();
  const tw = tip.offsetWidth || 240;
  const th = tip.offsetHeight || 52;
  const pad = 12;
  let left = r.left + r.width / 2 - tw / 2;
  left = Math.max(pad, Math.min(window.innerWidth - tw - pad, left));
  let top = r.top - th - 10;
  if (top < pad) top = r.bottom + 10;
  if (top + th > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - th - pad);
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function initSmartTooltips() {
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest?.('[data-tip-i18n]');
    if (!el) return;
    if (activeTipTarget !== el) showSmartTooltip(el);
  });
  document.addEventListener('mouseout', (e) => {
    if (!activeTipTarget) return;
    const rel = e.relatedTarget?.closest?.('[data-tip-i18n]');
    if (rel !== activeTipTarget) hideSmartTooltip();
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('[data-tip-i18n]');
    if (el && activeTipTarget !== el) showSmartTooltip(el);
  });
  document.addEventListener('focusout', () => hideSmartTooltip());
  document.addEventListener('click', (e) => {
    const dot = e.target.closest?.('.help-dot[data-tip-i18n]');
    if (dot) {
      e.preventDefault();
      e.stopPropagation();
      // Ignore synthetic click fired immediately after focusin/mouseover on the first touch tap
      if (activeTipTarget === dot && Date.now() - activeTipShownAt > 350) hideSmartTooltip();
      else showSmartTooltip(dot);
      return;
    }
    if (!e.target.closest?.('#smartTooltip')) hideSmartTooltip();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideSmartTooltip();
  });
  window.addEventListener('scroll', hideSmartTooltip, { passive: true });
}

// --- Built-in QR Scanner (Camera + Image/Screenshot Upload via native BarcodeDetector) ---
let qrStream = null;
let qrRafId = 0;

function extractPlanAddress(raw) {
  const m = String(raw || '').match(/plan1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}/i);
  return m ? m[0].toLowerCase() : null;
}

function applyScannedAddress(addr) {
  stopQrScanner();
  $('qrScanDialog')?.close();
  switchView('wallet');
  const inp = $('sendRecipient');
  if (inp) {
    inp.value = addr;
    inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('sendAmount')?.focus();
  }
  showToast(`${t('qrScanSuccess')} ${shortAddr(addr)}`);
}

function stopQrScanner() {
  if (qrRafId) {
    cancelAnimationFrame(qrRafId);
    qrRafId = 0;
  }
  if (qrStream) {
    try { qrStream.getTracks().forEach((tr) => tr.stop()); } catch { /* ignore */ }
    qrStream = null;
  }
  const vid = $('qrVideo');
  if (vid) vid.srcObject = null;
}

async function openQrScanner() {
  const dlg = $('qrScanDialog');
  const status = $('qrScanStatus');
  if (!dlg) return;
  status.textContent = t('qrScanHint');
  dlg.showModal();
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
    status.textContent = t('qrScanNoApi');
    return;
  }
  try {
    const detector = new BarcodeDetector({ formats: ['qr_code'] });
    qrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    const vid = $('qrVideo');
    vid.srcObject = qrStream;
    await vid.play();
    const scanLoop = async () => {
      if (!qrStream || !dlg.open) return;
      try {
        const codes = await detector.detect(vid);
        for (const c of codes) {
          const found = extractPlanAddress(c.rawValue);
          if (found) return applyScannedAddress(found);
        }
      } catch { /* keep scanning */ }
      qrRafId = requestAnimationFrame(scanLoop);
    };
    qrRafId = requestAnimationFrame(scanLoop);
  } catch {
    status.textContent = t('qrScanNoApi');
  }
}

async function decodeQrImageFile(file) {
  const status = $('qrScanStatus');
  if (!('BarcodeDetector' in window)) {
    if (status) status.textContent = t('qrScanNoApi');
    showToast(t('qrScanNoApi'));
    return;
  }
  try {
    const detector = new BarcodeDetector({ formats: ['qr_code'] });
    const bmp = await createImageBitmap(file);
    let codes = await detector.detect(bmp);
    for (const c of codes) {
      const found = extractPlanAddress(c.rawValue);
      if (found) { bmp.close?.(); return applyScannedAddress(found); }
    }
    // Fallback crops for mobile phone screenshots (like Roman's full-screen TG capture)
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const regions = [
      [0.05, 0.05, 0.45, 0.55],
      [0.15, 0.15, 0.70, 0.70],
      [0.0, 0.0, 0.55, 0.65],
      [0.20, 0.05, 0.60, 0.60],
    ];
    for (const [rx, ry, rw, rh] of regions) {
      const sx = Math.round(bmp.width * rx);
      const sy = Math.round(bmp.height * ry);
      const sw = Math.round(bmp.width * rw);
      const sh = Math.round(bmp.height * rh);
      canvas.width = Math.max(400, sw * 2);
      canvas.height = Math.max(400, sh * 2);
      ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      codes = await detector.detect(canvas);
      for (const c of codes) {
        const found = extractPlanAddress(c.rawValue);
        if (found) { bmp.close?.(); return applyScannedAddress(found); }
      }
    }
    bmp.close?.();
    if (status) status.textContent = t('qrScanNotFound');
    showToast(t('qrScanNotFound'));
  } catch {
    if (status) status.textContent = t('qrScanNotFound');
    showToast(t('qrScanNotFound'));
  }
}

async function init() {
  bindEvents();
  initSmartTooltips();
  applyI18n();
  // Clean start: NEVER auto-login into any shared demo mnemonic!
  // Restore only the user's own session across page refresh (F5 / Android pull-to-refresh).
  // Clears automatically on tab close or explicit Lock/Logout.
  try {
    const savedMode = sessionStorage.getItem(SESSION_MODE_KEY);
    const savedMnemonic = sessionStorage.getItem(SESSION_MNEMONIC_KEY);
    if (savedMnemonic) {
      const modeToUse = savedMode === 'local' ? 'local' : 'quick';
      await activateMnemonic(savedMnemonic, modeToUse);
      if (modeToUse === 'quick') showToast(t('toastSessionRestored'));
    } else if (savedMode === 'keplr' && window.keplr) {
      await connectKeplr();
    }
  } catch { /* ignore */ }
  renderWalletChrome();
  await Promise.all([refreshOverview(), refreshCustomModules(), refreshNetworkTxs()]);
  // Support direct shareable links: /?tx=..., /?addr=..., /?block=...
  try {
    const sp = new URLSearchParams(window.location.search);
    const deepQ = sp.get('tx') || sp.get('addr') || sp.get('block');
    if (deepQ) openExplorerQuery(deepQ, false);
  } catch { /* ignore */ }
  setInterval(refreshOverview, 5000);
  setInterval(refreshAccountData, 6000);
  setInterval(refreshCustomModules, 10000);
  setInterval(refreshNetworkTxs, 10000);
  setInterval(updateReinvestButtonState, 30000);
}

init();
