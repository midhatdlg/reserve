import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RsvpForm } from './RsvpForm';
import type { Invite, Rsvp } from '@/types';

function makeInvite(overrides: Partial<Invite> = {}): Invite {
  return {
    id: 'inv-1',
    wedding_id: 'wed-1',
    token: '',
    guest_name: 'Ada Lovelace',
    max_guests: 3,
    table_number: 7,
    table_name: 'Oak',
    group_name: null,
    email: null,
    phone: null,
    status: 'pending',
    responded_at: null,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

function fetchMock(impl: (url: string, init: RequestInit) => Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => impl(url, init)));
}

const ok = () =>
  new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });

function setup(max = 2, meals = ['Beef', 'Chicken', 'Vegetarian'], existing: Rsvp[] = []) {
  const user = userEvent.setup();
  render(<RsvpForm invite={makeInvite({ max_guests: max })} existingRsvps={existing} slug="ada-and-ben" mealOptions={meals} />);
  return user;
}

const heading = () => screen.getByRole('heading', { level: 2 });
const cont = () => screen.getByRole('button', { name: /continue/i });

async function toDetails(user: ReturnType<typeof userEvent.setup>, guest?: string) {
  if (guest) {
    await user.click(screen.getByRole('button', { name: /add another guest/i }));
    await user.type(screen.getByLabelText(/guest 2 full name/i), guest);
  }
  await user.click(cont());
}

describe('<RsvpForm /> step 1, who is coming', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('starts with one prefilled slot and shows step 1 of 3', () => {
    setup(3);
    expect(heading()).toHaveTextContent('Step 1 of 3');
    expect(heading()).toHaveTextContent('Who is coming?');
    const inputs = screen.getAllByRole('textbox');
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toHaveValue('Ada Lovelace');
    expect(cont()).toBeEnabled();
  });

  it('adds guests up to max_guests and focuses the new name field', async () => {
    const user = setup(2);
    await user.click(screen.getByRole('button', { name: /add another guest/i }));
    expect(screen.getByLabelText(/guest 2 full name/i)).toHaveFocus();
    expect(screen.queryByRole('button', { name: /add another guest/i })).toBeNull();
  });

  it('explains why Continue is disabled when a name is blank', async () => {
    const user = setup(2);
    await user.click(screen.getByRole('button', { name: /add another guest/i }));
    expect(cont()).toBeDisabled();
    expect(screen.getByText(/add a name for guest 2, or remove that guest/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /remove guest 2/i }));
    expect(cont()).toBeEnabled();
  });
});

describe('<RsvpForm /> step 2, attendance and meals', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('moves focus to the step heading and shows attendance and meal on one card', async () => {
    const user = setup(1);
    await toDetails(user);
    expect(heading()).toHaveTextContent('Step 2 of 3');
    expect(heading()).toHaveFocus();
    expect(screen.getByRole('radiogroup', { name: /attendance for ada lovelace/i })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: /meal for ada lovelace/i })).toBeInTheDocument();
  });

  it('requires a meal for anyone attending and says who still needs one', async () => {
    const user = setup(1);
    await toDetails(user);
    expect(screen.getByText(/choose whether ada lovelace is coming/i)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /joyfully accepts/i }));
    expect(cont()).toBeDisabled();
    expect(screen.getByText(/ada lovelace still needs a meal/i)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Beef' }));
    expect(cont()).toBeEnabled();
  });

  it('hides the meal and does not require one when a guest declines', async () => {
    const user = setup(1);
    await toDetails(user);
    await user.click(screen.getByRole('radio', { name: /regretfully declines/i }));
    expect(screen.queryByRole('radiogroup', { name: /meal for/i })).toBeNull();
    expect(cont()).toBeEnabled();
  });

  it('"Use the same meal for everyone" copies the meal to every attending guest', async () => {
    const user = setup(2);
    await toDetails(user, 'Sam Lee');
    const [beefAda, beefSam] = screen.getAllByRole('radio', { name: 'Beef' });
    await user.click(beefAda);
    await user.click(screen.getByRole('checkbox', { name: /same meal for everyone/i }));
    expect(beefSam).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getAllByRole('radio', { name: 'Chicken' })[1]);
    expect(screen.getAllByRole('radio', { name: 'Chicken' })[0]).toHaveAttribute('aria-checked', 'true');
  });
});

describe('<RsvpForm /> step 3, review and send', () => {
  beforeEach(() => vi.unstubAllGlobals());

  async function toReview(user: ReturnType<typeof userEvent.setup>) {
    await toDetails(user, 'Sam Lee');
    const accepts = screen.getAllByRole('radio', { name: /joyfully accepts/i });
    await user.click(accepts[0]);
    await user.click(screen.getAllByRole('radio', { name: 'Beef' })[0]);
    await user.type(screen.getByLabelText(/allergies or dietary needs for ada lovelace/i), 'no nuts');
    await user.click(screen.getAllByRole('radio', { name: /regretfully declines/i })[1]);
    await user.click(cont());
  }

  it('lists every guest with attendance and meal before sending', async () => {
    const user = setup(2);
    await toReview(user);
    expect(heading()).toHaveTextContent('Step 3 of 3');
    expect(heading()).toHaveTextContent('Check your reply');
    expect(screen.getByText('Attending · Beef · Notes: no nuts')).toBeInTheDocument();
    expect(screen.getByText('Not attending')).toBeInTheDocument();
  });

  it('Edit returns to step 1 with that guest name focused, and answers are kept', async () => {
    const user = setup(2);
    await toReview(user);
    await user.click(screen.getByRole('button', { name: /edit sam lee/i }));
    expect(heading()).toHaveTextContent('Step 1 of 3');
    const sam = screen.getByLabelText(/guest 2 full name/i);
    expect(sam).toHaveFocus();
    await user.clear(sam);
    await user.type(sam, 'Sam Leigh');
    await user.click(cont());
    await user.click(cont());
    expect(screen.getByText('Sam Leigh')).toBeInTheDocument();
    expect(screen.getByText('Attending · Beef · Notes: no nuts')).toBeInTheDocument();
  });

  it('Back moves to the previous step', async () => {
    const user = setup(2);
    await toReview(user);
    await user.click(screen.getByRole('button', { name: /back/i }));
    expect(heading()).toHaveTextContent('Step 2 of 3');
  });

  it('sends one payload for the whole party', async () => {
    const posts: Array<{ url: string; body: unknown }> = [];
    fetchMock(async (url, init) => {
      posts.push({ url, body: JSON.parse(init.body as string) });
      return ok();
    });
    const user = setup(2);
    await toReview(user);
    await user.click(screen.getByRole('button', { name: /send response/i }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/response saved/i));
    expect(posts[0].url).toBe('/api/rsvp');
    expect(posts[0].body).toEqual({
      guests: [
        { person_name: 'Ada Lovelace', attending: true, meal_preference: 'beef', dietary_notes: 'no nuts' },
        { person_name: 'Sam Lee', attending: false },
      ],
    });
  });

  it('shows the server error with role=alert', async () => {
    fetchMock(async () => new Response(JSON.stringify({ error: 'Invite not found.' }), { status: 404 }));
    const user = setup(2);
    await toReview(user);
    await user.click(screen.getByRole('button', { name: /send response/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/invite not found/i);
  });

  it('falls back to a generic error when the server returns no body', async () => {
    fetchMock(async () => new Response('not json', { status: 500 }));
    const user = setup(2);
    await toReview(user);
    await user.click(screen.getByRole('button', { name: /send response/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/submission failed/i);
  });

  it('opens on the review step for a guest who already replied', () => {
    const rsvps = [
      {
        id: 'r1', invite_id: 'inv-1', wedding_id: 'wed-1',
        person_name: 'Ada Lovelace', attending: true,
        meal_preference: 'beef', dietary_notes: null,
        created_at: new Date().toISOString(),
      } as Rsvp,
    ];
    setup(1, ['Beef'], rsvps);
    expect(heading()).toHaveTextContent('Step 3 of 3');
    expect(screen.getByText('Attending · Beef')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /send response/i })).toBeEnabled();
  });

  it('explains why Send is disabled when a saved reply has no meal', () => {
    const rsvps = [
      {
        id: 'r1', invite_id: 'inv-1', wedding_id: 'wed-1',
        person_name: 'Ada Lovelace', attending: true,
        meal_preference: null, dietary_notes: null,
        created_at: new Date().toISOString(),
      } as Rsvp,
    ];
    setup(1, ['Beef'], rsvps);
    expect(heading()).toHaveTextContent('Step 3 of 3');
    const send = screen.getByRole('button', { name: /send response/i });
    expect(send).toBeDisabled();
    expect(send).toHaveAccessibleDescription('Ada Lovelace still needs a meal.');
  });
});
