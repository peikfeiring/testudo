import { Link } from './route.tsx'

// Every statement here is about what the code does today. A change to what is read
// from a page, what is kept or who is shown it has to change this page with it.
export function Privacy() {
  return (
    <>
      <header className="page-head">
        <Link className="back" to="/">
          Testudo
        </Link>
        <h1 className="headline">Privacy</h1>
        <p className="lede">What Testudo reads, where it goes and who sees it.</p>
      </header>

      <section className="section">
        <h2 className="section-title">What a pasted page gives</h2>
        <div className="card card-body prose">
          <p>
            A page you paste is read in your browser and stays there. Only these parts of it are
            sent to Testudo:
          </p>
          <ul>
            <li>
              The name of your account and your villages: their names, their coordinates and, when
              the page shows it, whether attacks are on their way to each.
            </li>
            <li>
              From the rally point, the reinforcements you have on their way: from where, to where,
              which troops and when they arrive. And the attacks on their way to the village: from
              where and when they land.
            </li>
            <li>
              From the rally point and from the troops tab of the village statistics: how many
              of each unit belong to a village, wherever they are. They are kept day by day,
              to show how the group's troops grow.
            </li>
            <li>
              From a scout report: the village scouted, the time, the troops there, its resources
              or its buildings, and how many scouts went and died.
            </li>
          </ul>
          <p>
            Nothing else on the page is sent: not your messages, not your gold, nor anything about
            your hero.
          </p>
          <p>
            When a page cannot be read, Testudo is told which kind of page it was and which part
            failed, and nothing that was on it.
          </p>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">What signing in gives</h2>
        <div className="card card-body prose">
          <p>
            You sign in with Discord. Testudo keeps your Discord id and your username. It does not
            get your e-mail address and cannot read your messages.
          </p>
          <p>
            The Testudo bot looks up whether you are in your alliance's Discord server and whether
            you may manage it. That is what puts you in the group and what makes you its admin. It
            does not read what anybody writes there.
          </p>
          <p>
            One cookie keeps you signed in for 30 days, and one more lasts the few minutes that
            signing in takes. There are no others: no statistics, no advertising, no tracking.
          </p>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">What else is kept</h2>
        <div className="card card-body prose">
          <ul>
            <li>
              What you do here and with the bot in Discord: the def calls and scouting requests
              you make, your answers to them, the troops you say you sent, and your notes.
            </li>
            <li>
              Your role in the group, and whether its admins have marked you as a defender to be
              pinged about calls.
            </li>
            <li>
              The map that Travian publishes for everybody each night: every player's villages,
              population and alliance on the gameworld, kept night by night.
            </li>
          </ul>
          <p>
            A scout report is not kept. It is posted in Discord and that is the only place it is.
          </p>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Who sees it</h2>
        <div className="card card-body prose">
          <ul>
            <li>
              <strong>The members of your group</strong> see the def calls, who answered and how
              much each sent, the scouting requests with who asked and who is scouting, and which
              villages have attacks on their way, with the account they belong to.
            </li>
            <li>
              <strong>Its def leaders and admins</strong> also see which accounts have sent pages,
              with their number of villages and their population, the troops of every village and how strong the group's troops are from day to day,
              and who here plays an account that has left the alliance. Among the members, only
              those who play an account see its troops.
            </li>
            <li>
              <strong>Its admins</strong> also see the list of members, with Discord names and
              roles.
            </li>
            <li>
              <strong>Your alliance's Discord server.</strong> The bot posts def calls, scouting
              requests and scout reports in the channels the admins picked. It mentions you on a
              call when you are marked as a defender and one of your villages is near. Whoever can
              read those channels reads the posts.
            </li>
            <li>
              <strong>Other alliances</strong> see nothing. Each group is one alliance on one
              gameworld, and nothing crosses from one group to another.
            </li>
            <li>
              <strong>Whoever runs this Testudo</strong> can read all that is kept, in its
              database.
            </li>
          </ul>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Where it is kept</h2>
        <div className="card card-body prose">
          <p>
            On one server rented from the hosting company Hetzner, which holds the database as
            well. Discord holds what the bot posts there. Nothing is sold, and nothing is given to
            anybody else.
          </p>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Having it deleted</h2>
        <div className="card card-body prose">
          <p>
            Signing out ends your session. Nothing else is deleted on its own yet, and there is no
            button for deleting what is kept of you. Until there is, ask an admin of your group in
            Discord, who passes it on to whoever runs this Testudo.
          </p>
        </div>
      </section>
    </>
  )
}
