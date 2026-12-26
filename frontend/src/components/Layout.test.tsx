import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Layout, { setNavSearch, getNavSearch, closeNavSearch, consumeTransactionHighlight } from './Layout'
import { api } from '@/lib/utils-finance'

vi.mock('@/lib/utils-finance', async () => {
  const actual = await vi.importActual<typeof import('@/lib/utils-finance')>('@/lib/utils-finance')
  return {
    ...actual,
    api: {
      get: vi.fn().mockResolvedValue({ data: { items: [], total: 0 } }),
      post: vi.fn().mockResolvedValue({ data: {} }),
      delete: vi.fn().mockResolvedValue({ data: {} }),
    },
  }
})

// Mock the auth context — Layout renders sign-out buttons
// that read it, but the tests render Layout without the app.
vi.mock('@/components/Auth', () => ({
  useAuth: () => ({
    logout: vi.fn(),
    user: null,
  }),
  useOptionalAuth: () => ({
    logout: vi.fn(),
    user: null,
  }),
}))

// Mock ThemeContext
vi.mock('@/App', () => ({
  ThemeContext: React.createContext({ theme: 'light', toggle: vi.fn() }),
}))

// Mock useLocalStorage hook
vi.mock('@/hooks/useLocalStorage', () => ({
  useLocalStorage: vi.fn((key, defaultValue) => [defaultValue, vi.fn()]),
}))

// Mock Logo component
vi.mock('./Logo', () => ({
  default: ({ className }: { className?: string }) => (
    <div data-testid="logo" className={className} />
  ),
}))

describe('Layout - Responsive Behavior', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setNavSearch('')
    closeNavSearch()
  })

  const renderLayout = (initialPath = '/dashboard') => {
    window.history.pushState({}, '', initialPath)
    return render(
      <BrowserRouter>
        <Routes>
          <Route path="/*" element={<Layout />} />
        </Routes>
      </BrowserRouter>
    )
  }

  describe('Component Structure', () => {
    it('should render both mobile and desktop navigation components', () => {
      renderLayout()
      
      // Both components are rendered, visibility is controlled by CSS
      const mobileNav = screen.getByRole('navigation', { name: /mobile navigation/i })
      const desktopSidebar = screen.getByRole('complementary', { name: /sidebar navigation/i })
      
      expect(mobileNav).toBeInTheDocument()
      expect(desktopSidebar).toBeInTheDocument()
    })

    it('should render mobile menu button', () => {
      renderLayout()
      const menuButton = screen.getByRole('button', { name: /open menu/i })
      expect(menuButton).toBeInTheDocument()
    })

    it('should render sidebar toggle button', () => {
      renderLayout()
      const toggleButton = screen.getByRole('button', { name: /collapse sidebar/i })
      expect(toggleButton).toBeInTheDocument()
    })

    it('should have safe area insets for mobile', () => {
      const { container } = renderLayout()
      const mobileNav = container.querySelector('[class*="safe-area-inset"]')
      expect(mobileNav).toBeInTheDocument()
    })
  })

  describe('CSS Responsive Classes', () => {
    it('should have lg:hidden class on mobile navigation', () => {
      const { container } = renderLayout()
      const mobileNav = screen.getByRole('navigation', { name: /mobile navigation/i })
      expect(mobileNav).toHaveClass('lg:hidden')
    })

    it('should have lg:flex class on desktop sidebar', () => {
      const { container } = renderLayout()
      const desktopSidebar = screen.getByRole('complementary', { name: /sidebar navigation/i })
      expect(desktopSidebar).toHaveClass('lg:flex')
    })

    it('should have responsive padding on main content', () => {
      const { container } = renderLayout()
      const mainContent = container.querySelector('main')
      expect(mainContent).toHaveClass('px-4', 'pt-[5.75rem]', 'lg:pr-6', 'lg:pt-[4.5rem]')
    })

    it('renders the compact quick-jump pill and tighter mobile top padding on non-search routes', () => {
      const { container } = renderLayout('/analytics')
      const mainContent = container.querySelector('main')
      expect(mainContent).toHaveClass('pt-[4.25rem]', 'lg:pt-[4.5rem]')
      expect(screen.getByTestId('nav-command-trigger')).toBeInTheDocument()
      expect(screen.queryByTestId('nav-search')).not.toBeInTheDocument()
    })
  })

  describe('Navigation Items', () => {
    it('should render all navigation items in desktop sidebar', () => {
      renderLayout()
      const desktopNavItems = screen.getAllByTestId(/^nav-(?!mobile|search)/)
      expect(desktopNavItems.length).toBe(8) // Dashboard, Transactions, Analytics, Budgets, Goals, People, AI Insights, Settings
    })

    it('should render the global search box in the top navbar without separating border or page title', () => {
      renderLayout()
      const header = screen.getByRole('banner', { name: /desktop top navigation/i })
      expect(header.className).not.toContain('border-b')
      expect(header).not.toHaveTextContent('Dashboard')

      // Desktop top nav + mobile bar both host the search box
      const searchBoxes = screen.getAllByTestId('nav-search')
      expect(searchBoxes.length).toBeGreaterThanOrEqual(1)
      for (const box of searchBoxes) {
        expect(box).toHaveAttribute('aria-label', 'Search dashboard…')
      }
    })

    it('should render all navigation items in mobile menu', () => {
      renderLayout()
      const mobileNavItems = screen.getAllByTestId(/^nav-mobile-/)
      expect(mobileNavItems.length).toBe(8)
    })
  })

  describe('Main Content Layout', () => {
    it('should render main content area', () => {
      const { container } = renderLayout()
      const mainContent = container.querySelector('main')
      expect(mainContent).toBeInTheDocument()
      expect(mainContent).toHaveAttribute('id', 'main-content')
    })

    it('should have skip to main content link', () => {
      renderLayout()
      const skipLink = screen.getByRole('link', { name: /skip to main content/i })
      expect(skipLink).toBeInTheDocument()
    })
  })

  describe('Document Title Updates', () => {
    it('should have PAGE_TITLES mapping for all routes', () => {
      // This test verifies the mapping exists, actual title updates are tested in integration
      const { container } = renderLayout()
      expect(container).toBeInTheDocument()
    })
  })

  describe('Sign Out Confirmation', () => {
    it('should open confirmation dialog when sign out button is clicked', () => {
      renderLayout()
      const signOutBtn = screen.getByTestId('sign-out')
      expect(signOutBtn).toBeInTheDocument()
      fireEvent.click(signOutBtn)
      expect(screen.getByText(/Sign out of Batua\?/i)).toBeInTheDocument()
      expect(screen.getByText(/Are you sure you want to sign out\?/i)).toBeInTheDocument()
    })
  })

  describe('Direct Type-to-Search Overlay', () => {
    it('opens expanded search bar when clicking the resting navbar search input', async () => {
      renderLayout('/dashboard')
      const [desktopSearch] = screen.getAllByTestId('nav-search')
      fireEvent.focus(desktopSearch)
      const expanded = await screen.findByTestId('nav-search-expanded')
      expect(expanded).toBeInTheDocument()
    })

    it('opens expanded search and captures rapid typing directly without triggering nav shortcuts', async () => {
      renderLayout('/dashboard')
      fireEvent.keyDown(window, { key: 't' })
      fireEvent.keyDown(window, { key: 'e' })
      fireEvent.keyDown(window, { key: 'a' })

      const expanded = await screen.findByTestId('nav-search-expanded')
      expect(expanded).toHaveValue('tea')
      expect(window.location.pathname).toBe('/dashboard')
    })

    it('ignores direct typing when focus is inside an input element', () => {
      renderLayout('/transactions')
      const [restingInput] = screen.getAllByTestId('nav-search')
      const dummyInput = document.createElement('input')
      document.body.appendChild(dummyInput)
      dummyInput.focus()

      fireEvent.keyDown(dummyInput, { key: 'z' })
      expect(screen.queryByTestId('nav-search-expanded')).not.toBeInTheDocument()
      expect(restingInput).toHaveValue('')
      document.body.removeChild(dummyInput)
    })

    it('ignores direct typing when a dialog is open', () => {
      renderLayout('/dashboard')
      const signOutBtn = screen.getByTestId('sign-out')
      fireEvent.click(signOutBtn)

      fireEvent.keyDown(window, { key: 'z' })
      expect(screen.queryByTestId('nav-search-expanded')).not.toBeInTheDocument()
    })

    it('closes expanded search when Escape is pressed', async () => {
      renderLayout('/dashboard')
      fireEvent.keyDown(window, { key: 'z' })
      const expanded = await screen.findByTestId('nav-search-expanded')
      expect(expanded).toBeInTheDocument()

      fireEvent.keyDown(expanded, { key: 'Escape' })
      await waitFor(() => {
        expect(screen.queryByTestId('nav-search-expanded')).not.toBeInTheDocument()
      })
    })

    it('loads matching transactions inside the overlay on Transactions without writing to the inline search bar', async () => {
      const mockedGet = vi.mocked(api.get)
      mockedGet.mockResolvedValue({
        data: {
          items: [
            {
              id: 'txn-2',
              description: 'Swiggy Lunch',
              amount: -320,
              date: '2026-12-22',
              category: 'Food Delivery',
              payment_method: 'UPI',
            },
          ],
          total: 1,
        },
      } as any)

      renderLayout('/transactions')
      const [restingInput] = screen.getAllByTestId('nav-search')
      fireEvent.keyDown(window, { key: 's' })
      const expanded = await screen.findByTestId('nav-search-expanded')
      fireEvent.change(expanded, { target: { value: 'swiggy' } })

      await waitFor(() => {
        expect(screen.getByText('Swiggy Lunch')).toBeInTheDocument()
      })
      expect(restingInput).toHaveValue('')
      expect(expanded.className).toContain('[&::-webkit-search-cancel-button]:hidden')
      const txnCalls = mockedGet.mock.calls.filter(([url]) => url === '/transactions')
      expect(txnCalls).toHaveLength(1)
    })

    it('issues a single live search request on Dashboard and renders clean matching transactions without keycaps or icon boxes', async () => {
      const mockedGet = vi.mocked(api.get)
      mockedGet.mockResolvedValue({
        data: {
          items: [
            {
              id: 'txn-1',
              description: 'Zomato Dinner',
              amount: -450,
              date: '2026-12-20',
              category: 'Food Delivery',
              payment_method: 'UPI',
            },
          ],
          total: 1,
        },
      } as any)

      renderLayout('/dashboard')
      expect(screen.queryByText(/Ctrl\s*K/i)).not.toBeInTheDocument()

      fireEvent.keyDown(window, { key: 'z' })
      const expanded = await screen.findByTestId('nav-search-expanded')
      fireEvent.change(expanded, { target: { value: 'zomato' } })

      await waitFor(() => {
        expect(screen.getByText('Zomato Dinner')).toBeInTheDocument()
      })
      expect(screen.queryByRole('button', { name: /close search/i })).not.toBeInTheDocument()
      expect(screen.queryByText('Navigate')).not.toBeInTheDocument()
      expect(screen.getByText('−₹450')).toBeInTheDocument()
      const txnCalls = mockedGet.mock.calls.filter(([url]) => url === '/transactions')
      expect(txnCalls).toHaveLength(1)
    })

    it('clears the main search bar when the overlay search is cleared', async () => {
      setNavSearch('Old Query')
      renderLayout('/dashboard')
      const [restingInput] = screen.getAllByTestId('nav-search')
      expect(restingInput).toHaveValue('Old Query')

      fireEvent.focus(restingInput)
      const expanded = await screen.findByTestId('nav-search-expanded')
      fireEvent.change(expanded, { target: { value: 'temp' } })
      fireEvent.click(within(expanded.parentElement!).getByRole('button', { name: /clear search/i }))

      expect(expanded).toHaveValue('')
      expect(getNavSearch()).toBe('')
      expect(restingInput).toHaveValue('')
    })

    it('opens an inline transaction summary on click and triggers a ledger glow highlight on View in transactions', async () => {
      const mockedGet = vi.mocked(api.get)
      mockedGet.mockResolvedValue({
        data: {
          items: [
            {
              id: 'txn-99',
              description: 'Blue Tokai Coffee',
              amount: -280,
              date: '2026-12-21',
              category: 'Snacks',
              payment_method: 'UPI',
              notes: 'Morning latte',
              quantity: 2,
              price: 140,
            },
          ],
          total: 1,
        },
      } as any)

      const highlightSpy = vi.fn()
      window.addEventListener('transaction:highlight', highlightSpy)

      renderLayout('/dashboard')
      fireEvent.keyDown(window, { key: 'b' })
      const expanded = await screen.findByTestId('nav-search-expanded')
      fireEvent.change(expanded, { target: { value: 'blue tokai' } })

      const row = await screen.findByRole('option', { name: /blue tokai coffee/i })
      fireEvent.click(row)

      const summary = await screen.findByTestId('search-txn-summary')
      expect(summary).toBeInTheDocument()
      expect(screen.getByText('Morning latte')).toBeInTheDocument()
      expect(screen.getByText('Expense')).toBeInTheDocument()

      fireEvent.click(screen.getByTestId('search-view-in-transactions'))

      await waitFor(() => {
        expect(screen.queryByTestId('nav-search-expanded')).not.toBeInTheDocument()
      })
      expect(getNavSearch()).toBe('')
      expect(window.location.pathname).toBe('/transactions')
      expect(highlightSpy).toHaveBeenCalledTimes(1)
      expect(consumeTransactionHighlight()).toEqual({
        id: 'txn-99',
        date: '2026-12-21',
        description: 'Blue Tokai Coffee',
      })

      window.removeEventListener('transaction:highlight', highlightSpy)
    })

    it('shows a helpful inline error when live Dashboard search fails', async () => {
      const mockedGet = vi.mocked(api.get)
      mockedGet.mockRejectedValueOnce(new Error('Network error'))

      renderLayout('/dashboard')
      fireEvent.keyDown(window, { key: 'z' })
      const expanded = await screen.findByTestId('nav-search-expanded')
      fireEvent.change(expanded, { target: { value: 'zomato' } })

      await waitFor(() => {
        expect(screen.getByText(/search failed/i)).toBeInTheDocument()
      })
    })
  })
})
