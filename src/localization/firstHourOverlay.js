// AL-SHOW-5 — reviewed first-hour overlay for the four shipped non-English locales.
// These rows are the sign-off: every string that fires in the first hour from the
// row-409 capture inventory (localizableCaptionMessages — accessibility cues, the
// massline instrument, and the authored recipe captions) plus the boot plate copy a
// player reads first. Whole-string lookups only — unlike PHRASES these are never
// substituted inside a longer machine-translated string, so a caption cannot leak
// into unrelated copy. Terms follow glossary/ and the reviewed store register
// (the rope is cabo / câble / Seil / cabo).

const L = (es, fr, de, pt) => Object.freeze({ 'es-ES': es, 'fr-FR': fr, 'de-DE': de, 'pt-BR': pt });

export const FIRST_HOUR_OVERLAY = Object.freeze({
  // Boot plate (index.html template copy on the first paint).
  'SpaceFace': L('SpaceFace', 'SpaceFace', 'SpaceFace', 'SpaceFace'),
  'SPACEFACE': L('SPACEFACE', 'SPACEFACE', 'SPACEFACE', 'SPACEFACE'),
  'SPACEFACE · FLIGHT SYSTEMS': L(
    'SPACEFACE · SISTEMAS DE VUELO',
    'SPACEFACE · SYSTÈMES DE VOL',
    'SPACEFACE · FLUGSYSTEME',
    'SPACEFACE · SISTEMAS DE VOO',
  ),
  'Initializing systems…': L(
    'Inicializando sistemas…',
    'Initialisation des systèmes…',
    'Systeme werden initialisiert…',
    'Inicializando sistemas…',
  ),
  'Preparing your next departure': L(
    'Preparando tu próxima salida',
    'Préparation de votre prochain départ',
    'Dein nächster Abflug wird vorbereitet',
    'Preparando a sua próxima partida',
  ),
  '00:00': L('00:00', '00:00', '00:00', '00:00'),
  '0%': L('0%', '0%', '0%', '0%'),

  // Accessibility cue captions.
  'Pull deployed': L('Tracción desplegada', 'Traction déployée', 'Zug ausgebracht', 'Tração implantada'),
  'Shove deployed': L('Empujón desplegado', 'Poussée déployée', 'Stoß ausgebracht', 'Empurrão implantado'),
  'Wedge deployed': L('Cono desplegado', 'Cône déployé', 'Konus ausgebracht', 'Cone implantado'),
  'Skim sheet deployed': L(
    'Lámina de deslizamiento desplegada',
    'Voile de glisse déployée',
    'Gleitfläche ausgebracht',
    'Lâmina de deslize implantada',
  ),
  'Anchor deployed': L('Semilla desplegada', 'Graine déployée', 'Seed ausgebracht', 'Semente implantada'),
  'Rope taut': L('Cabo tenso', 'Câble tendu', 'Seil gespannt', 'Cabo tenso'),
  'Incoming telegraph': L('Telegrafía entrante', 'Télégraphe entrant', 'Telegraph eingehend', 'Telegrafia entrante'),

  // Massline instrument captions.
  "Rope's on.": L('Cabo puesto.', 'Câble pris.', 'Seil dran.', 'Cabo preso.'),
  "Easy — she's straining.": L('Despacio — está tirante.', 'Doucement — elle force.', 'Langsam — sie spannt.', 'Devagar — ela está forçando.'),
  'Reeling in.': L('Recogiendo.', 'On embobine.', 'Holt ein.', 'Recolhendo.'),
  "Rope's away.": L('Cabo suelto.', 'Câble parti.', 'Seil weg.', 'Cabo solto.'),
  "Rope's gone.": L('Cabo roto.', 'Câble cassé.', 'Seil gerissen.', 'Cabo partido.'),
  'Ropes singing.': L('Dos cabos cantando.', 'Deux câbles qui chantent.', 'Zwei Seile singen.', 'Dois cabos cantando.'),

  // Ambient fauna and machine captions (the authored recipe sentences).
  'A drifter sings.': L('Una errante canta.', 'Un errant chante.', 'Ein Drifter singt.', 'Um errante canta.'),
  'A grazer calls.': L('Un ramoneador llama.', 'Un brouteur appelle.', 'Ein Graser ruft.', 'Um pastante chama.'),
  'A hunter growls.': L('Un cazador gruñe.', 'Un chasseur grogne.', 'Ein Jäger knurrt.', 'Um caçador rosna.'),
  'A brood vessel hums.': L('Una nave de cría zumba.', 'Un vaisseau-couvée bourdonne.', 'Ein Brutschiff summt.', 'Uma nave de cria zune.'),
  'A relay bearer answers.': L('Un portador de relé responde.', 'Un porteur de relais répond.', 'Ein Relaisträger antwortet.', 'Um portador de relé responde.'),
  'The colony chatters.': L('La colonia parlotea.', 'La colonie jacasse.', 'Die Kolonie schnattert.', 'A colônia tagarela.'),
  'A scavenger clicks.': L('Un carroñero chasquea.', 'Un charognard cliquette.', 'Ein Aasfresser klickt.', 'Um necrófago estala.'),
  'An attached organism rumbles.': L('Un organismo adherido retumba.', 'Un organisme accroché gronde.', 'Ein angesessener Organismus rumort.', 'Um organismo preso ressoa.'),
  'The surveyor sweeps.': L('El topógrafo barre.', 'L’arpenteur balaie.', 'Der Vermesser fegt.', 'O agrimensor varre.'),
  'The custodian cycles.': L('El custodio cicla.', 'Le gardien fait son cycle.', 'Der Verwalter taktet.', 'O zelador cicla.'),
  'The auditor ticks.': L('El auditor hace tictac.', 'L’auditeur fait tic-tac.', 'Der Prüfer tickt.', 'O auditor faz tique-taque.'),
  'The witness rings.': L('El testigo suena.', 'Le témoin sonne.', 'Der Zeuge läutet.', 'A testemunha soa.'),
  'The shepherd pulses.': L('El pastor pulsa.', 'Le berger pulse.', 'Der Hirte pulsiert.', 'O pastor pulsa.'),
  'The mason knocks.': L('El cantero golpea.', 'Le maçon frappe.', 'Der Maurer klopft.', 'O pedreiro bate.'),
  'The executor sounds.': L('El ejecutor suena.', 'L’exécuteur résonne.', 'Der Vollstrecker ertönt.', 'O executor soa.'),
  'The courier whistles.': L('El mensajero silba.', 'Le coursier siffle.', 'Der Kurier pfeift.', 'O mensageiro assobia.'),
  'The conservator hums.': L('El conservador tararea.', 'Le conservateur fredonne.', 'Der Konservator summt.', 'O conservador zune.'),
  'The measure counts.': L('La medida cuenta.', 'La mesure compte.', 'Das Maß zählt.', 'A medida conta.'),
  'The boundary walker calls.': L('El caminante del límite llama.', 'Le marcheur de borne appelle.', 'Der Grenzgänger ruft.', 'O caminhante da fronteira chama.'),
  'The appeals clerk chimes.': L('El escribiente de apelaciones tañe.', 'Le greffier des appels tinte.', 'Der Berufungsklerk klingelt.', 'O escrivão de recursos tilinta.'),
  'The debris sorter clacks.': L('El clasificador de restos traquetea.', 'La trieuse de débris claque.', 'Der Trümmersortierer klackert.', 'O classificador de detritos estala.'),
  'The sleeping jury murmurs.': L('El jurado dormido murmura.', 'Le jury endormi murmure.', 'Die schlafende Jury murmelt.', 'O júri adormecido murmura.'),
  'Dockside voices mingle.': L('Voces del muelle se mezclan.', 'Des voix du quai se mêlent.', 'Dockstimmen mischen sich.', 'Vozes do cais se misturam.'),
  'The market desk chimes.': L('Suena el mostrador del mercado.', 'Le comptoir du marché tinte.', 'Die Markttheke klingelt.', 'O balcão do mercado toca.'),
  'The berth hums.': L('El atraque zumba.', 'Le poste bourdonne.', 'Der Liegeplatz summt.', 'O berço zune.'),
  'A berth takes them in.': L('Un atraque los acoge.', 'Un poste les accueille.', 'Ein Liegeplatz nimmt sie auf.', 'Um berço os acolhe.'),
  'The shift bell rings.': L('La campana del turno suena.', 'La cloche de quart sonne.', 'Die Schichtglocke läutet.', 'O sino do turno toca.'),

  // Wrecks, posts, horns, damage and warnings.
  'Hot wreck metal ticks as it cools.': L('El metal caliente del pecio chasquea al enfriarse.', 'Le métal brûlant de l’épave cliquette en refroidissant.', 'Heißes Wrackmetall tickt beim Abkühlen.', 'O metal quente do destroço estala ao esfriar.'),
  'A burning wreck groans as it settles.': L('Un pecio en llamas cruje al asentarse.', 'Une épave en feu gémit en se tassant.', 'Ein brennendes Wrack ächzt, während es sich setzt.', 'Um destroço em chamas range ao se acomodar.'),
  'The star lets go of everything.': L('La estrella lo suelta todo.', 'L’étoile lâche tout.', 'Der Stern lässt alles los.', 'A estrela solta tudo.'),
  'The post throws you.': L('El poste te lanza.', 'La borne te propulse.', 'Der Pfosten schleudert dich.', 'O poste arremessa você.'),
  'The post goes dark.': L('El poste se apaga.', 'La borne s’éteint.', 'Der Pfosten wird dunkel.', 'O poste se apaga.'),
  'A post lights up.': L('Un poste se enciende.', 'Une borne s’allume.', 'Ein Pfosten leuchtet auf.', 'Um poste se acende.'),
  'Work wakes nearby.': L('El trabajo despierta cerca.', 'Le travail s’éveille tout près.', 'In der Nähe erwacht die Arbeit.', 'O trabalho desperta por perto.'),
  'Mission accepted.': L('Misión aceptada.', 'Mission acceptée.', 'Mission angenommen.', 'Missão aceita.'),
  'Drive winding up.': L('La propulsión toma impulso.', 'La propulsion monte en régime.', 'Der Antrieb fährt hoch.', 'A propulsão está acelerando.'),
  'A pilot honks.': L('Un piloto toca la bocina.', 'Un pilote klaxonne.', 'Ein Pilot hupt.', 'Um piloto buzina.'),
  'A pilot honks twice.': L('Un piloto toca la bocina dos veces.', 'Un pilote klaxonne deux fois.', 'Ein Pilot hupt zweimal.', 'Um piloto buzina duas vezes.'),
  'A pilot leans on the horn.': L('Un piloto se pega a la bocina.', 'Un pilote s’acharne sur le klaxon.', 'Ein Pilot hupt anhaltend.', 'Um piloto não larga a buzina.'),
  'A hauler blasts its horn.': L('Un transportista hace sonar la bocina.', 'Un convoyeur fait hurler son klaxon.', 'Ein Frachtfahrer lässt sein Horn dröhnen.', 'Um transportador dispara a buzina.'),
  'A hauler blasts twice.': L('Un transportista toca dos veces.', 'Un convoyeur klaxonne deux fois.', 'Ein Frachtfahrer hupt zweimal.', 'Um transportador buzina duas vezes.'),
  'A hauler leans on its horn.': L('Un transportista se pega a la bocina.', 'Un convoyeur s’acharne sur son klaxon.', 'Ein Frachtfahrer hupt anhaltend.', 'Um transportador não larga a buzina.'),
  'A subsystem burns out.': L('Un subsistema se quema.', 'Un sous-système grille.', 'Ein Teilsystem brennt durch.', 'Um subsistema queima.'),
  'A drive subsystem goes down.': L('Cae un subsistema de propulsión.', 'Un sous-système de propulsion lâche.', 'Ein Antriebsteilsystem fällt aus.', 'Um subsistema de propulsão cai.'),
  'A sensor subsystem goes dark.': L('Se apaga un subsistema de sensores.', 'Un sous-système de capteurs s’éteint.', 'Ein Sensorteilsystem erlischt.', 'Um subsistema de sensores se apaga.'),
  'A weapon subsystem fails.': L('Falla un subsistema de armas.', 'Un sous-système d’armement tombe en panne.', 'Ein Waffenteilsystem versagt.', 'Um subsistema de armas falha.'),
  'A hull breaches.': L('Un casco se perfora.', 'Une coque cède.', 'Ein Rumpf bricht auf.', 'Um casco se rompe.'),
  'A round slips past.': L('Un disparo pasa rozando.', 'Un tir passe tout près.', 'Ein Schuss zischt vorbei.', 'Um disparo passa raspando.'),
  'A hostile lines up a shot.': L('Un hostil te apunta.', 'Un hostile ajuste son tir.', 'Ein Feind legt an.', 'Um hostil prepara o tiro.'),
  'The chain is about to break.': L('La cadena está a punto de romperse.', 'La chaîne va se rompre.', 'Die Kette reißt gleich.', 'A cadeia está prestes a quebrar.'),
  'You are being pulled over.': L('Te están dando el alto.', 'On t’ordonne de t’arrêter.', 'Du wirst angehalten.', 'Mandaram você encostar.'),
  'The rock is about to fracture.': L('La roca está a punto de fracturarse.', 'Le rocher va se fracturer.', 'Der Felsen bricht gleich.', 'A rocha está prestes a se partir.'),
  'The drill is running hot.': L('El taladro se está calentando.', 'La foreuse chauffe.', 'Der Bohrer läuft heiß.', 'A broca está superaquecendo.'),
  'Gas vents from the seam.': L('Sale gas del filón.', 'Du gaz s’échappe du filon.', 'Gas entweicht aus der Erzader.', 'Gás escapa do filão.'),
  'A jump gate hums.': L('Una puerta de salto zumba.', 'Une porte de saut bourdonne.', 'Ein Sprungtor summt.', 'Um portão de salto zune.'),
  'A wormhole throat moans.': L('La garganta de un agujero de gusano gime.', 'La gorge d’un trou de ver gémit.', 'Der Schlund eines Wurmlochs stöhnt.', 'A garganta de um buraco de minhoca geme.'),

  // Refusals, fuel, and machine states.
  'No ammunition.': L('Sin munición.', 'Sans munitions.', 'Keine Munition.', 'Sem munição.'),
  'No valid target.': L('Sin objetivo válido.', 'Pas de cible valide.', 'Kein gültiges Ziel.', 'Sem alvo válido.'),
  'Action refused.': L('Acción rechazada.', 'Action refusée.', 'Aktion verweigert.', 'Ação recusada.'),
  'Fuel reserve.': L('Reserva de combustible.', 'Réserve de carburant.', 'Treibstoffreserve.', 'Reserva de combustível.'),
  'Fuel empty.': L('Combustible agotado.', 'Carburant épuisé.', 'Treibstoff leer.', 'Combustível esgotado.'),
  'Machine working.': L('Máquina en marcha.', 'Machine en marche.', 'Maschine arbeitet.', 'Máquina trabalhando.'),
  'Machine jammed.': L('Máquina atascada.', 'Machine bloquée.', 'Maschine klemmt.', 'Máquina emperrada.'),
  'Anomaly evidence.': L('Evidencia de anomalía.', 'Preuve d’anomalie.', 'Anomalienachweis.', 'Evidência de anomalia.'),

  // Kills.
  'Light kill.': L('Baja ligera.', 'Élimination légère.', 'Leichter Abschuss.', 'Abate leve.'),
  'Heavy kill.': L('Baja pesada.', 'Élimination lourde.', 'Schwerer Abschuss.', 'Abate pesado.'),
  'Kill.': L('Baja.', 'Élimination.', 'Abschuss.', 'Abate.'),
  'Kill confirmed.': L('Baja confirmada.', 'Élimination confirmée.', 'Abschuss bestätigt.', 'Abate confirmado.'),
  'Capital destroyed.': L('Nave capital destruida.', 'Vaisseau capital détruit.', 'Großkampfschiff zerstört.', 'Nave capital destruída.'),

  // The line and the winch.
  'The rope lets go.': L('El cabo suelta.', 'Le câble lâche.', 'Das Seil lässt los.', 'O cabo solta.'),
  'The rope snaps.': L('El cabo se rompe.', 'Le câble casse.', 'Das Seil reißt.', 'O cabo arrebenta.'),
  'The winch reels in.': L('El cabrestante recoge.', 'Le treuil enroule.', 'Die Winde spult ein.', 'O guincho recolhe.'),
  'The cable cracks.': L('El cable cruje.', 'Le câble craque.', 'Das Kabel knackt.', 'O cabo estala.'),
  'The rope cuts free.': L('El cabo se corta.', 'Le câble se coupe.', 'Das Seil wird durchtrennt.', 'O cabo é cortado.'),
  'The throw leaves the hand.': L('El lanzamiento sale de la mano.', 'Le lancer quitte la main.', 'Der Wurf verlässt die Hand.', 'O arremesso sai da mão.'),

  // Onboarding and flight cues.
  'The shift begins.': L('Comienza el turno.', 'Le quart commence.', 'Die Schicht beginnt.', 'O turno começa.'),
  'A moment lands.': L('Un momento aterriza.', 'Un moment se pose.', 'Ein Moment setzt auf.', 'Um momento assenta.'),
  'Thrusters come up.': L('Los propulsores se activan.', 'Les propulseurs montent.', 'Triebwerke laufen hoch.', 'Os propulsores sobem.'),
  'Thrusters burning.': L('Propulsores encendidos.', 'Propulseurs allumés.', 'Triebwerke brennen.', 'Propulsores queimando.'),
  'Boost engaged.': L('Impulso activado.', 'Boost enclenché.', 'Boost eingelegt.', 'Boost engatado.'),
  'Boost kick.': L('Tirón de impulso.', 'À-coup de boost.', 'Boost-Schub.', 'Tranco de boost.'),
  'Brakes bite.': L('Los frenos muerden.', 'Les freins mordent.', 'Bremsen beißen.', 'Os freios mordem.'),
  'Attitude jets hiss.': L('Los chorros de actitud silban.', 'Les jets d’attitude sifflent.', 'Lagedüsen zischen.', 'Os jatos de atitude sibilam.'),
  'Scanner pulse.': L('Pulso del escáner.', 'Impulsion du scanneur.', 'Scanner-Impuls.', 'Pulso do scanner.'),
  'Mining beam on.': L('Rayo minero activo.', 'Rayon minier actif.', 'Abbaustrahl an.', 'Feixe de mineração ativo.'),
  'The rock chips.': L('La roca se astilla.', 'Le rocher s’écaille.', 'Der Felsen splittert.', 'A rocha lasca.'),
  'Beam locked on the seam.': L('Rayo fijado en el filón.', 'Rayon verrouillé sur le filon.', 'Strahl auf der Erzader fixiert.', 'Feixe travado no filão.'),
  'Pulse laser fires.': L('El láser de pulsos dispara.', 'Le laser à impulsions tire.', 'Pulslaser feuert.', 'O laser de pulsos dispara.'),
  'The instructor speaks.': L('El instructor habla.', 'L’instructeur parle.', 'Der Ausbilder spricht.', 'O instrutor fala.'),
  'Radio keys open.': L('La radio abre canal.', 'La radio ouvre le canal.', 'Funk öffnet den Kanal.', 'O rádio abre o canal.'),
  'Radio closes.': L('La radio cierra.', 'La radio ferme.', 'Funk schließt.', 'O rádio fecha.'),
  'Story channel opens.': L('El canal de historia abre.', 'Le canal de l’histoire s’ouvre.', 'Storykanal öffnet.', 'O canal de história abre.'),

  // Wanted, shields, reactor.
  'You are wanted.': L('Estás buscado.', 'Vous êtes recherché.', 'Du wirst gesucht.', 'Você está procurado.'),
  'The warrant clears.': L('La orden se limpia.', 'Le mandat se dissipe.', 'Der Haftbefehl klingt ab.', 'O mandado é limpo.'),
  'Shields down.': L('Escudos caídos.', 'Boucliers à plat.', 'Schilde unten.', 'Escudos caídos.'),
  'Shields blow out.': L('Los escudos estallan.', 'Les boucliers sautent.', 'Schilde fliegen raus.', 'Os escudos estouram.'),

  // Dock and station.
  'The latch locks.': L('El enganche cierra.', 'Le loquet verrouille.', 'Die Verankerung sperrt.', 'O engate trava.'),
  'Docking clamp seats.': L('La abrazadera de atraque asienta.', 'Le dispositif d’amarrage se cale.', 'Die Dockklammer sitzt.', 'A abraçadeira de atracação assenta.'),
  'Leaving the dock.': L('Saliendo del muelle.', 'Départ du dock.', 'Abflug vom Dock.', 'Saindo do cais.'),
  'The capture lane holds.': L('La vía de captura sostiene.', 'Le couloir de capture tient.', 'Die Fangspur hält.', 'A faixa de captura segura.'),
  'The station hums.': L('La estación zumba.', 'La station bourdonne.', 'Die Station summt.', 'A estação zune.'),

  // Field deploys and loops.
  'Pull deploys.': L('La tracción se despliega.', 'La traction se déploie.', 'Der Zug fährt aus.', 'A tração se implanta.'),
  'Shove deploys.': L('El empujón se despliega.', 'La poussée se déploie.', 'Der Stoß fährt aus.', 'O empurrão se implanta.'),
  'Wedge deploys.': L('El cono se despliega.', 'Le cône se déploie.', 'Der Konus fährt aus.', 'O cone se implanta.'),
  'Incoming telegraph.': L('Telegrafía entrante.', 'Télégraphe entrant.', 'Telegraph eingehend.', 'Telegrafia entrante.'),
  'Pull holding.': L('La tracción sostiene.', 'La traction tient.', 'Der Zug hält.', 'A tração segura.'),
  'Shove holding.': L('El empujón sostiene.', 'La poussée tient.', 'Der Stoß hält.', 'O empurrão segura.'),
  'Wedge holding.': L('El cono sostiene.', 'Le cône tient.', 'Der Konus hält.', 'O cone segura.'),

  // Receipts and mission state.
  'Credits received.': L('Créditos recibidos.', 'Crédits reçus.', 'Credits erhalten.', 'Créditos recebidos.'),
  'Contract complete.': L('Contrato completado.', 'Contrat terminé.', 'Vertrag erfüllt.', 'Contrato concluído.'),
  'Cruise engaged.': L('Crucero activado.', 'Croisière enclenchée.', 'Reiseflug eingelegt.', 'Cruzeiro engatado.'),

  // The positional-bearing template — placeholders stay intact in every locale.
  "{sound}, {clock} o'clock.": L(
    '{sound}, a las {clock} en punto.',
    '{sound}, à {clock} heures.',
    '{sound}, auf {clock} Uhr.',
    '{sound}, às {clock} em ponto.',
  ),
});

export default FIRST_HOUR_OVERLAY;
